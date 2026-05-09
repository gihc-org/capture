use serde::{Deserialize, Serialize};

#[derive(Debug, Serialize, Deserialize, sqlx::FromRow, Clone)]
pub struct User {
    pub id: String,
    pub username: String,
    #[serde(skip)]
    pub password_hash: String,
    pub created_at: String,
}

#[derive(Debug, Serialize, Deserialize, sqlx::FromRow)]
pub struct Group {
    pub id: String,
    pub name: String,
    pub created_by: String,
    pub created_at: String,
}

#[derive(Debug, Serialize, Deserialize, sqlx::FromRow)]
pub struct Node {
    pub id: String,
    pub content: String,
    pub parent_id: Option<String>,
    pub position: i64,
    pub owner_id: Option<String>,
    pub created_at: String,
    pub updated_at: String,
}

#[derive(Debug, Serialize, Deserialize, sqlx::FromRow)]
pub struct Edge {
    pub id: String,
    pub from_id: String,
    pub to_id: String,
    pub kind: String,
    pub created_at: String,
}

#[derive(Debug, Serialize, Deserialize, sqlx::FromRow)]
pub struct NodeShare {
    pub id: String,
    pub node_id: String,
    pub shared_with_user_id: Option<String>,
    pub shared_with_group_id: Option<String>,
    pub can_edit: bool,
    pub created_at: String,
}

// ── Request bodies ────────────────────────────────────────────────────────────

#[derive(Debug, Deserialize)]
pub struct RegisterRequest {
    pub username: String,
    pub password: String,
}

#[derive(Debug, Deserialize)]
pub struct LoginRequest {
    pub username: String,
    pub password: String,
}

#[derive(Debug, Deserialize)]
pub struct CreateNode {
    pub content: String,
    pub parent_id: Option<String>,
}

#[derive(Debug, Deserialize)]
pub struct UpdateNode {
    pub content: Option<String>,
    pub parent_id: Option<Option<String>>,
    pub position: Option<i64>,
}

#[derive(Debug, Deserialize)]
pub struct CreateEdge {
    pub from_id: String,
    pub to_id: String,
    pub kind: String,
}

#[derive(Debug, Deserialize)]
pub struct CreateGroup {
    pub name: String,
}

#[derive(Debug, Deserialize)]
pub struct AddGroupMember {
    pub user_id: String,
}

#[derive(Debug, Deserialize)]
pub struct CreateShare {
    pub shared_with_user_id: Option<String>,
    pub shared_with_group_id: Option<String>,
    pub can_edit: Option<bool>,
}

// ── Response types ────────────────────────────────────────────────────────────

#[derive(Debug, Serialize)]
pub struct UserPublic {
    pub id: String,
    pub username: String,
    pub created_at: String,
}

impl From<User> for UserPublic {
    fn from(u: User) -> Self {
        Self { id: u.id, username: u.username, created_at: u.created_at }
    }
}

#[derive(Debug, Serialize, sqlx::FromRow)]
pub struct NodeShareDetail {
    pub id: String,
    pub node_id: String,
    pub shared_with_user_id: Option<String>,
    pub shared_with_username: Option<String>,
    pub shared_with_group_id: Option<String>,
    pub shared_with_group_name: Option<String>,
    pub can_edit: bool,
    pub created_at: String,
}

#[derive(Debug, Serialize, sqlx::FromRow)]
pub struct GroupWithMembers {
    pub id: String,
    pub name: String,
    pub created_by: String,
    pub created_at: String,
}
