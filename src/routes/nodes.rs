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
    models::{CreateNode, Node, UpdateNode},
    AppState,
};

pub fn router() -> Router<AppState> {
    Router::new()
        .route("/nodes", get(list_nodes).post(create_node))
        .route("/nodes/{id}", axum::routing::patch(update_node).delete(delete_node))
}

const VISIBLE_CTE: &str = "
WITH visible AS (
    SELECT n.id FROM nodes n
    WHERE n.owner_id = ?1
      OR n.owner_id IS NULL
      OR EXISTS (
          SELECT 1 FROM node_shares ns
          WHERE ns.node_id = n.id AND (
              ns.shared_with_user_id = ?1
              OR ns.shared_with_group_id IN (
                  SELECT gm.group_id FROM group_members gm WHERE gm.user_id = ?1
              )
              OR (ns.shared_with_user_id IS NULL AND ns.shared_with_group_id IS NULL)
          )
      )
)
";

async fn list_nodes(
    State(state): State<AppState>,
    headers: axum::http::HeaderMap,
) -> Result<Json<Vec<Node>>, StatusCode> {
    let user = authenticate(&state, &headers).await?;

    let sql = format!(
        "{VISIBLE_CTE}
         SELECT n.id, n.content, n.parent_id, n.position, n.owner_id, n.created_at, n.updated_at
         FROM nodes n
         JOIN visible v ON v.id = n.id
         ORDER BY n.parent_id NULLS FIRST, n.position ASC"
    );

    let nodes = sqlx::query_as::<_, Node>(&sql)
        .bind(&user.id)
        .fetch_all(&state.db)
        .await
        .map_err(|_| StatusCode::INTERNAL_SERVER_ERROR)?;

    Ok(Json(nodes))
}

async fn create_node(
    State(state): State<AppState>,
    headers: axum::http::HeaderMap,
    Json(body): Json<CreateNode>,
) -> Result<Json<Node>, StatusCode> {
    let user = authenticate(&state, &headers).await?;

    let id = Uuid::new_v4().to_string();
    let now = Utc::now().to_rfc3339();

    let position: i64 = sqlx::query_scalar(
        "SELECT COALESCE(MAX(position) + 1, 0) FROM nodes WHERE parent_id IS ?",
    )
    .bind(&body.parent_id)
    .fetch_one(&state.db)
    .await
    .map_err(|_| StatusCode::INTERNAL_SERVER_ERROR)?;

    sqlx::query(
        "INSERT INTO nodes (id, content, parent_id, position, owner_id, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?)",
    )
    .bind(&id)
    .bind(&body.content)
    .bind(&body.parent_id)
    .bind(position)
    .bind(&user.id)
    .bind(&now)
    .bind(&now)
    .execute(&state.db)
    .await
    .map_err(|_| StatusCode::INTERNAL_SERVER_ERROR)?;

    let node = sqlx::query_as::<_, Node>(
        "SELECT id, content, parent_id, position, owner_id, created_at, updated_at
         FROM nodes WHERE id = ?",
    )
    .bind(&id)
    .fetch_one(&state.db)
    .await
    .map_err(|_| StatusCode::INTERNAL_SERVER_ERROR)?;

    Ok(Json(node))
}

async fn update_node(
    State(state): State<AppState>,
    headers: axum::http::HeaderMap,
    Path(id): Path<String>,
    Json(body): Json<UpdateNode>,
) -> Result<Json<Node>, StatusCode> {
    let user = authenticate(&state, &headers).await?;
    let now = Utc::now().to_rfc3339();

    let can_edit = sqlx::query_scalar::<_, i64>(
        "SELECT 1 FROM nodes n
         WHERE n.id = ?
           AND (
               n.owner_id = ?
               OR n.owner_id IS NULL
               OR EXISTS (
                   SELECT 1 FROM node_shares ns
                   WHERE ns.node_id = n.id AND ns.can_edit = 1 AND (
                       ns.shared_with_user_id = ?
                       OR ns.shared_with_group_id IN (
                           SELECT gm.group_id FROM group_members gm WHERE gm.user_id = ?
                       )
                   )
               )
           )",
    )
    .bind(&id)
    .bind(&user.id)
    .bind(&user.id)
    .bind(&user.id)
    .fetch_optional(&state.db)
    .await
    .map_err(|_| StatusCode::INTERNAL_SERVER_ERROR)?;

    if can_edit.is_none() {
        return Err(StatusCode::FORBIDDEN);
    }

    if let Some(content) = &body.content {
        sqlx::query("UPDATE nodes SET content = ?, updated_at = ? WHERE id = ?")
            .bind(content)
            .bind(&now)
            .bind(&id)
            .execute(&state.db)
            .await
            .map_err(|_| StatusCode::INTERNAL_SERVER_ERROR)?;
    }

    if let Some(parent_id) = &body.parent_id {
        sqlx::query("UPDATE nodes SET parent_id = ?, updated_at = ? WHERE id = ?")
            .bind(parent_id.as_deref())
            .bind(&now)
            .bind(&id)
            .execute(&state.db)
            .await
            .map_err(|_| StatusCode::INTERNAL_SERVER_ERROR)?;
    }

    if let Some(position) = body.position {
        sqlx::query("UPDATE nodes SET position = ?, updated_at = ? WHERE id = ?")
            .bind(position)
            .bind(&now)
            .bind(&id)
            .execute(&state.db)
            .await
            .map_err(|_| StatusCode::INTERNAL_SERVER_ERROR)?;
    }

    let node = sqlx::query_as::<_, Node>(
        "SELECT id, content, parent_id, position, owner_id, created_at, updated_at
         FROM nodes WHERE id = ?",
    )
    .bind(&id)
    .fetch_optional(&state.db)
    .await
    .map_err(|_| StatusCode::INTERNAL_SERVER_ERROR)?
    .ok_or(StatusCode::NOT_FOUND)?;

    Ok(Json(node))
}

async fn delete_node(
    State(state): State<AppState>,
    headers: axum::http::HeaderMap,
    Path(id): Path<String>,
) -> Result<StatusCode, StatusCode> {
    let user = authenticate(&state, &headers).await?;

    let rows =
        sqlx::query("DELETE FROM nodes WHERE id = ? AND (owner_id = ? OR owner_id IS NULL)")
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
