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
    models::{CreateEdge, Edge},
    AppState,
};

const VALID_KINDS: &[&str] = &["inspireret_af", "modsiger", "relaterer_til"];

pub fn router() -> Router<AppState> {
    Router::new()
        .route("/edges", get(list_edges).post(create_edge))
        .route("/edges/{id}", axum::routing::delete(delete_edge))
}

async fn list_edges(State(state): State<AppState>) -> Result<Json<Vec<Edge>>, StatusCode> {
    let edges = sqlx::query_as::<_, Edge>(
        "SELECT id, from_id, to_id, kind, created_at FROM edges ORDER BY created_at",
    )
    .fetch_all(&state.db)
    .await
    .map_err(|_| StatusCode::INTERNAL_SERVER_ERROR)?;

    Ok(Json(edges))
}

async fn create_edge(
    State(state): State<AppState>,
    Json(body): Json<CreateEdge>,
) -> Result<Json<Edge>, StatusCode> {
    if !VALID_KINDS.contains(&body.kind.as_str()) {
        return Err(StatusCode::UNPROCESSABLE_ENTITY);
    }
    if body.from_id == body.to_id {
        return Err(StatusCode::UNPROCESSABLE_ENTITY);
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
        "SELECT id, from_id, to_id, kind, created_at FROM edges WHERE from_id = ? AND to_id = ? AND kind = ?",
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
    Path(id): Path<String>,
) -> Result<StatusCode, StatusCode> {
    let rows = sqlx::query("DELETE FROM edges WHERE id = ?")
        .bind(&id)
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
