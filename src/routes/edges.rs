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
    models::{CreateEdge, Edge},
    AppState,
};

const VALID_KINDS: &[&str] = &["inspireret_af", "modsiger", "relaterer_til"];

pub fn router() -> Router<AppState> {
    Router::new()
        .route("/edges", get(list_edges).post(create_edge))
        .route("/edges/{id}", axum::routing::delete(delete_edge))
}

async fn list_edges(
    State(state): State<AppState>,
    headers: axum::http::HeaderMap,
) -> Result<Json<Vec<Edge>>, StatusCode> {
    let user = authenticate(&state, &headers).await?;

    let edges = sqlx::query_as::<_, Edge>(
        "WITH visible AS (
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
         SELECT e.id, e.from_id, e.to_id, e.kind, e.created_at
         FROM edges e
         WHERE e.from_id IN (SELECT id FROM visible)
           AND e.to_id IN (SELECT id FROM visible)
         ORDER BY e.created_at",
    )
    .bind(&user.id)
    .fetch_all(&state.db)
    .await
    .map_err(|_| StatusCode::INTERNAL_SERVER_ERROR)?;

    Ok(Json(edges))
}

async fn create_edge(
    State(state): State<AppState>,
    headers: axum::http::HeaderMap,
    Json(body): Json<CreateEdge>,
) -> Result<Json<Edge>, StatusCode> {
    let user = authenticate(&state, &headers).await?;

    if !VALID_KINDS.contains(&body.kind.as_str()) {
        return Err(StatusCode::UNPROCESSABLE_ENTITY);
    }
    if body.from_id == body.to_id {
        return Err(StatusCode::UNPROCESSABLE_ENTITY);
    }

    let owns_from: Option<String> = sqlx::query_scalar(
        "SELECT id FROM nodes WHERE id = ? AND (owner_id = ? OR owner_id IS NULL)",
    )
    .bind(&body.from_id)
    .bind(&user.id)
    .fetch_optional(&state.db)
    .await
    .map_err(|_| StatusCode::INTERNAL_SERVER_ERROR)?;

    if owns_from.is_none() {
        return Err(StatusCode::FORBIDDEN);
    }

    let id = Uuid::new_v4().to_string();
    let now = Utc::now().to_rfc3339();

    sqlx::query(
        "INSERT OR IGNORE INTO edges (id, from_id, to_id, kind, created_at) VALUES (?, ?, ?, ?, ?)",
    )
    .bind(&id)
    .bind(&body.from_id)
    .bind(&body.to_id)
    .bind(&body.kind)
    .bind(&now)
    .execute(&state.db)
    .await
    .map_err(|_| StatusCode::INTERNAL_SERVER_ERROR)?;

    let edge = sqlx::query_as::<_, Edge>(
        "SELECT id, from_id, to_id, kind, created_at
         FROM edges WHERE from_id = ? AND to_id = ? AND kind = ?",
    )
    .bind(&body.from_id)
    .bind(&body.to_id)
    .bind(&body.kind)
    .fetch_one(&state.db)
    .await
    .map_err(|_| StatusCode::INTERNAL_SERVER_ERROR)?;

    Ok(Json(edge))
}

async fn delete_edge(
    State(state): State<AppState>,
    headers: axum::http::HeaderMap,
    Path(id): Path<String>,
) -> Result<StatusCode, StatusCode> {
    let user = authenticate(&state, &headers).await?;

    let rows = sqlx::query(
        "DELETE FROM edges WHERE id = ?
         AND from_id IN (
             SELECT id FROM nodes WHERE owner_id = ? OR owner_id IS NULL
         )",
    )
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
