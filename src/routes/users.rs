use axum::{extract::State, http::StatusCode, response::Json, routing::get, Router};

use crate::{auth::authenticate, models::UserPublic, AppState};

pub fn router() -> Router<AppState> {
    Router::new().route("/users", get(list_users))
}

async fn list_users(
    State(state): State<AppState>,
    headers: axum::http::HeaderMap,
) -> Result<Json<Vec<UserPublic>>, StatusCode> {
    authenticate(&state, &headers).await?;

    let users = sqlx::query_as::<_, crate::models::User>(
        "SELECT id, username, password_hash, created_at FROM users ORDER BY username",
    )
    .fetch_all(&state.db)
    .await
    .map_err(|_| StatusCode::INTERNAL_SERVER_ERROR)?;

    Ok(Json(users.into_iter().map(UserPublic::from).collect()))
}
