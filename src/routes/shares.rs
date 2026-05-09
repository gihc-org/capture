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
    models::{CreateShare, NodeShareDetail},
    AppState,
};

pub fn router() -> Router<AppState> {
    Router::new()
        .route("/nodes/{id}/shares", get(list_shares).post(create_share))
        .route(
            "/nodes/{id}/shares/{share_id}",
            axum::routing::delete(delete_share),
        )
}

async fn list_shares(
    State(state): State<AppState>,
    headers: axum::http::HeaderMap,
    Path(node_id): Path<String>,
) -> Result<Json<Vec<NodeShareDetail>>, StatusCode> {
    let user = authenticate(&state, &headers).await?;

    let owner: Option<String> =
        sqlx::query_scalar("SELECT owner_id FROM nodes WHERE id = ?")
            .bind(&node_id)
            .fetch_optional(&state.db)
            .await
            .map_err(|_| StatusCode::INTERNAL_SERVER_ERROR)?
            .flatten();

    if owner.as_deref() != Some(&user.id) {
        return Err(StatusCode::FORBIDDEN);
    }

    let shares = sqlx::query_as::<_, NodeShareDetail>(
        "SELECT ns.id, ns.node_id,
                ns.shared_with_user_id, u.username AS shared_with_username,
                ns.shared_with_group_id, g.name AS shared_with_group_name,
                ns.can_edit, ns.created_at
         FROM node_shares ns
         LEFT JOIN users u ON u.id = ns.shared_with_user_id
         LEFT JOIN groups g ON g.id = ns.shared_with_group_id
         WHERE ns.node_id = ?
         ORDER BY ns.created_at",
    )
    .bind(&node_id)
    .fetch_all(&state.db)
    .await
    .map_err(|_| StatusCode::INTERNAL_SERVER_ERROR)?;

    Ok(Json(shares))
}

async fn create_share(
    State(state): State<AppState>,
    headers: axum::http::HeaderMap,
    Path(node_id): Path<String>,
    Json(body): Json<CreateShare>,
) -> Result<(StatusCode, Json<NodeShareDetail>), StatusCode> {
    let user = authenticate(&state, &headers).await?;

    let owner: Option<String> =
        sqlx::query_scalar("SELECT owner_id FROM nodes WHERE id = ?")
            .bind(&node_id)
            .fetch_optional(&state.db)
            .await
            .map_err(|_| StatusCode::INTERNAL_SERVER_ERROR)?
            .flatten();

    if owner.as_deref() != Some(&user.id) {
        return Err(StatusCode::FORBIDDEN);
    }

    if body.shared_with_user_id.is_some() && body.shared_with_group_id.is_some() {
        return Err(StatusCode::UNPROCESSABLE_ENTITY);
    }

    let id = Uuid::new_v4().to_string();
    let now = Utc::now().to_rfc3339();
    let can_edit = body.can_edit.unwrap_or(false);

    sqlx::query(
        "INSERT OR REPLACE INTO node_shares
         (id, node_id, shared_with_user_id, shared_with_group_id, can_edit, created_at)
         VALUES (?, ?, ?, ?, ?, ?)",
    )
    .bind(&id)
    .bind(&node_id)
    .bind(&body.shared_with_user_id)
    .bind(&body.shared_with_group_id)
    .bind(can_edit)
    .bind(&now)
    .execute(&state.db)
    .await
    .map_err(|e| {
        if e.to_string().contains("FOREIGN KEY") {
            StatusCode::UNPROCESSABLE_ENTITY
        } else {
            StatusCode::INTERNAL_SERVER_ERROR
        }
    })?;

    let share = sqlx::query_as::<_, NodeShareDetail>(
        "SELECT ns.id, ns.node_id,
                ns.shared_with_user_id, u.username AS shared_with_username,
                ns.shared_with_group_id, g.name AS shared_with_group_name,
                ns.can_edit, ns.created_at
         FROM node_shares ns
         LEFT JOIN users u ON u.id = ns.shared_with_user_id
         LEFT JOIN groups g ON g.id = ns.shared_with_group_id
         WHERE ns.id = ?",
    )
    .bind(&id)
    .fetch_one(&state.db)
    .await
    .map_err(|_| StatusCode::INTERNAL_SERVER_ERROR)?;

    Ok((StatusCode::CREATED, Json(share)))
}

async fn delete_share(
    State(state): State<AppState>,
    headers: axum::http::HeaderMap,
    Path((node_id, share_id)): Path<(String, String)>,
) -> Result<StatusCode, StatusCode> {
    let user = authenticate(&state, &headers).await?;

    let owner: Option<String> =
        sqlx::query_scalar("SELECT owner_id FROM nodes WHERE id = ?")
            .bind(&node_id)
            .fetch_optional(&state.db)
            .await
            .map_err(|_| StatusCode::INTERNAL_SERVER_ERROR)?
            .flatten();

    if owner.as_deref() != Some(&user.id) {
        return Err(StatusCode::FORBIDDEN);
    }

    let rows =
        sqlx::query("DELETE FROM node_shares WHERE id = ? AND node_id = ?")
            .bind(&share_id)
            .bind(&node_id)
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
