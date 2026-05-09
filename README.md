# capture — notes.apps.gihc.online

Hurtig tanke-capture og organisering, inspireret af Emacs org-capture og FreeMind.

To modes:
- **Capture** — skriv en tanke, tryk Enter, den er gemt. Nul friktion.
- **Organiser** — træstruktur med drag-and-drop hierarki og typede relationer mellem noder (inspireret af, modsiger, relaterer til).

## Stack

- Rust + Axum (API + statiske filer)
- SQLite via SQLx
- Vanilla JS frontend

## Kør lokalt

```bash
cp .env.example .env
# Rediger .env — sæt API_KEY

cargo run
# Åbn http://localhost:3000
```

Log ind med den API-nøgle du satte i `.env`.

## Deploy

Kræver at `infra`-projektet er sat op på VPS'en (delt Caddy + `platform_net`).

```bash
# Første gang — installér ansible-collection
ansible-galaxy collection install -r ansible/requirements.yml

# Udfyld vault (vault_notes_api_key, vault_simply_account, vault_simply_api_key)
# og kryptér:
ansible-vault encrypt ansible/group_vars/all/vault.yml

# Deploy test-miljø + smoke test
ansible-playbook ansible/deploy-test.yml -i ansible/inventory.yml --ask-vault-pass

# Fuld deploy (test → beta → prod)
ansible-playbook ansible/deploy.yml -i ansible/inventory.yml --ask-vault-pass
```

Deploy-flowet:
1. Rsync kildekode til `/opt/notes/` på VPS
2. Skriver `.env`-filer fra vault
3. Bygger og starter Docker-containers (joiner `platform_net`)
4. Skriver `notes.caddy` til `/opt/platform/caddy/conf.d/`
5. Genindlæser platform Caddy
6. Opretter DNS A-records hos Simply.com (idempotent)
7. Kører smoke test

## Miljøer

| Miljø | URL |
|-------|-----|
| Prod | https://notes.apps.gihc.online |
| Beta | https://beta.notes.apps.gihc.online |
| Test | https://test.notes.apps.gihc.online |

## API

Alle endpoints kræver headeren `x-api-key: <nøgle>`.

| Method | Path | Beskrivelse |
|--------|------|-------------|
| `GET` | `/api/nodes` | Alle noder |
| `POST` | `/api/nodes` | Opret node `{content, parent_id?}` |
| `PATCH` | `/api/nodes/:id` | Opdatér `{content?, parent_id??, position?}` |
| `DELETE` | `/api/nodes/:id` | Slet node (cascade) |
| `GET` | `/api/edges` | Alle relationer |
| `POST` | `/api/edges` | Opret relation `{from_id, to_id, kind}` |
| `DELETE` | `/api/edges/:id` | Fjern relation |

Gyldige `kind`-værdier: `inspireret_af`, `modsiger`, `relaterer_til`.

## Datamodel

```
nodes: id, content, parent_id (nullable), position, created_at, updated_at
edges: id, from_id, to_id, kind, created_at
```

Noder danner et træ via `parent_id`. Krydsreferencer (DAG-semantik) håndteres af `edges`.

## Rollback

```bash
git log --oneline -5
git checkout <commit>
ansible-playbook ansible/deploy.yml -i ansible/inventory.yml --ask-vault-pass
git checkout main
```
