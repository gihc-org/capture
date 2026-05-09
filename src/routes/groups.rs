use axum::{
    extract::{Path, State},
    http::StatusCode,
    response::Json,
    routing::get,
    Router,
};
use chrono::Utc;
use uuid::Uuid;

use crate::{
    auth::authenticate,
    models::{AddGroupMember, CreateGroup, GroupWithMembers, UserPublic},
    AppState,
};

pub fn router() -> Router<AppState> {
    Router::new()
        .route("/groups", get(list_groups).post(create_group))
        .route("/groups/{id}", axum::routing::delete(delete_group))
        .route(
            "/groups/{id}/members",
            get(list_members).post(add_member),
        )
        .route(
            "/groups/{id}/members/{user_id}",
            axum::routing::delete(remove_member),
        )
}

async fn list_groups(
    State(state): State<AppState>,
    headers: axum::http::HeaderMap,
) -> Result<Json<Vec<GroupWithMembers>>, StatusCode> {
    let user = authenticate(&state, &headers).await?;

    let groups = sqlx::query_as::<_, GroupWithMembers>(
        "SELECT id, name, created_by, created_at FROM groups
         WHERE created_by = ?
            OR id IN (SELECT group_id FROM group_members WHERE user_id = ?)
         ORDER BY name",
    )
    .bind(&user.id)
    .bind(&user.id)
    .fetch_all(&state.db)
    .await
    .map_err(|_| StatusCode::INTERNAL_SERVER_ERROR)?;

    Ok(Json(groups))
}

async fn create_group(
    State(state): State<AppState>,
    headers: axum::http::HeaderMap,
    Json(body): Json<CreateGroup>,
) -> Result<(StatusCode, Json<GroupWithMembers>), StatusCode> {
    let user = authenticate(&state, &headers).await?;

    let name = body.name.trim().to_string();
    if name.is_empty() || name.len() > 100 {
        return Err(StatusCode::UNPROCESSABLE_ENTITY);
    }

    let id = Uuid::new_v4().to_string();
    let now = Utc::now().to_rfc3339();

    sqlx::query(
        "INSERT INTO groups (id, name, created_by, created_at) VALUES (?, ?, ?, ?)",
    )
    .bind(&id)
    .bind(&name)
    .bind(&user.id)
    .bind(&now)
    .execute(&state.db)
    .await
    .map_err(|_| StatusCode::INTERNAL_SERVER_ERROR)?;

    sqlx::query(
        "INSERT INTO group_members (group_id, user_id, added_at) VALUES (?, ?, ?)",
    )
    .bind(&id)
    .bind(&user.id)
    .bind(&now)
    .execute(&state.db)
    .await
    .map_err(|_| StatusCode::INTERNAL_SERVER_ERROR)?;

    let group = GroupWithMembers { id, name, created_by: user.id, created_at: now };
    Ok((StatusCode::CREATED, Json(group)))
}

async fn delete_group(
    State(state): State<AppState>,
    headers: axum::http::HeaderMap,
    Path(id): Path<String>,
) -> Result<StatusCode, StatusCode> {
    let user = authenticate(&state, &headers).await?;

    let rows = sqlx::query("DELETE FROM groups WHERE id = ? AND created_by = ?")
        .bind(&id)
        .bind(&user.id)
        .execute(&state.db)
        .await
        .map_err(|_| StatusCode::INTERNAL_SERVER_ERROR)?
        .rows_affected();

    if rows == 0 {
        Err(StatusCode::NOT_FOUND)
    } else {
        Ok(StatusCode::NO_CONTENT)
    }
}

async fn list_members(
    State(state): State<AppState>,
    headers: axum::http::HeaderMap,
    Path(id): Path<String>,
) -> Result<Json<Vec<UserPublic>>, StatusCode> {
    let user = authenticate(&state, &headers).await?;

    let is_member: Option<String> = sqlx::query_scalar(
        "SELECT group_id FROM group_members WHERE group_id = ? AND user_id = ?",
    )
    .bind(&id)
    .bind(&user.id)
    .fetch_optional(&state.db)
    .await
    .map_err(|_| StatusCode::INTERNAL_SERVER_ERROR)?;

    if is_member.is_none() {
        return Err(StatusCode::FORBIDDEN);
    }

    let members = sqlx::query_as::<_, crate::models::User>(
        "SELECT u.id, u.username, u.password_hash, u.created_at
         FROM users u
         JOIN group_members gm ON gm.user_id = u.id
         WHERE gm.group_id = ?
         ORDER BY u.username",
    )
    .bind(&id)
    .fetch_all(&state.db)
    .await
    .map_err(|_| StatusCode::INTERNAL_SERVER_ERROR)?;

    Ok(Json(members.into_iter().map(UserPublic::from).collect()))
}

async fn add_member(
    State(state): State<AppState>,
    headers: axum::http::HeaderMap,
    Path(id): Path<String>,
    Json(body): Json<AddGroupMember>,
) -> Result<StatusCode, StatusCode> {
    let user = authenticate(&state, &headers).await?;

    let is_owner: Option<String> = sqlx::query_scalar(
        "SELECT id FROM groups WHERE id = ? AND created_by = ?",
    )
    .bind(&id)
    .bind(&user.id)
    .fetch_optional(&state.db)
    .await
    .map_err(|_| StatusCode::INTERNAL_SERVER_ERROR)?;

    if is_owner.is_none() {
        return Err(StatusCode::FORBIDDEN);
    }

    let now = Utc::now().to_rfc3339();
    sqlx::query(
        "INSERT OR IGNORE INTO group_members (group_id, user_id, added_at) VALUES (?, ?, ?)",
    )
    .bind(&id)
    .bind(&body.user_id)
    .bind(&now)
    .execute(&state.db)
    .await
    .map_err(|_| StatusCode::INTERNAL_SERVER_ERROR)?;

    Ok(StatusCode::NO_CONTENT)
}

async fn remove_member(
    State(state): State<AppState>,
    headers: axum::http::HeaderMap,
    Path((id, user_id)): Path<(String, String)>,
) -> Result<StatusCode, StatusCode> {
    let user = authenticate(&state, &headers).await?;

    let is_owner: Option<String> = sqlx::query_scalar(
        "SELECT id FROM groups WHERE id = ? AND created_by = ?",
    )
    .bind(&id)
    .bind(&user.id)
    .fetch_optional(&state.db)
    .await
    .map_err(|_| StatusCode::INTERNAL_SERVER_ERROR)?;

    if is_owner.is_none() && user.id != user_id {
        return Err(StatusCode::FORBIDDEN);
    }

    sqlx::query("DELETE FROM group_members WHERE group_id = ? AND user_id = ?")
        .bind(&id)
        .bind(&user_id)
        .execute(&state.db)
        .await
        .map_err(|_| StatusCode::INTERNAL_SERVER_ERROR)?;

    Ok(StatusCode::NO_CONTENT)
}
