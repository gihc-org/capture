pub mod auth;
pub mod config;
pub mod db;
pub mod models;
pub mod routes;

use axum::Router;
use sqlx::SqlitePool;
use tower_http::{cors::CorsLayer, services::ServeDir};

use config::Config;

#[derive(Clone)]
pub struct AppState {
    pub db: SqlitePool,
    pub config: Config,
}

pub fn app(state: AppState) -> Router {
    let api = Router::new()
        .merge(routes::nodes::router())
        .merge(routes::edges::router())
        .merge(routes::groups::router())
        .merge(routes::shares::router())
        .merge(routes::users::router())
        .with_state(state.clone());

    Router::new()
        .nest("/api", api)
        .merge(routes::auth::router().with_state(state))
        .fallback_service(ServeDir::new("static"))
        .layer(CorsLayer::permissive())
}
