# TODO

## Migrer til Kubernetes (k3s)

`../infra` er migreret fra Caddy + Docker Compose til k3s (se `../infra/README.md`
og `../infra/TODO.md`, Fase 4). `capture` følger `hyfer`s mønster: app-repoet
ejer sine egne k8s-manifester i `k8s/`, image bygges i GitHub Actions og pushes
til GHCR, ingress verificeres med `letsencrypt-staging` før skift til
`letsencrypt-prod`. Den gamle Docker Compose/Ansible-baserede prod/test-opsætning
(`ansible/deploy.yml`, `ansible/deploy-test.yml`, `ansible/deploy-promote.yml`,
`notes.apps.gihc.online`) kører stadig uændret ved siden af.

- [x] Secrets-strategi afklaret: `JWT_SECRET` opbevares i `pass`, oprettes
      imperativt i clusteret via `kubectl create secret generic` — intet
      Secret-manifest committes. Kombineret med k3s' `secrets-encryption`
      (slået til i `../infra`, se `../infra/README.md`) for kryptering at rest.
- [x] Container-image-strategi afklaret: GHCR (`ghcr.io/gihc-org/capture`),
      bygget i `.github/workflows/build.yml` ved push til `trunk`.
- [x] `Namespace`, `PersistentVolumeClaim`, `Deployment`, `Service`, `Ingress`
      oprettet i `k8s/` for test-miljøet (`capture.test.gihc.online`)
- [ ] Verificér `capture.test.gihc.online` fuldt ud: `kubectl apply -f k8s/`,
      opret `capture-test`-secreten, kør `scripts/create-dns-record.sh`, skift
      ingress fra `letsencrypt-staging` til `-prod` efter verifikation, kør
      `scripts/smoke-test.sh`
- [ ] Migrer prod og beta til k8s (kun test er dækket indtil videre)
- [ ] Fjern `docker-compose.yml`, `docker-compose.prod.yml`,
      `ansible/deploy*.yml` og `ansible/templates/notes.caddy.j2` når prod/beta
      er migreret og verificeret

## Udskift SQLite med Grafeo (grafdatabase)

ADR-0020 og ADR-0021 (i `../adrs`) beskriver den nuværende datamodel: SQLite
med adjacency list (`parent_id` på `nodes`) + separat `edges`-tabel til
krydsreferencer. [Grafeo](https://grafeo.dev/) er en Rust-baseret, **embeddable**
grafdatabase (understøtter GQL/Cypher/SPARQL/Gremlin/GraphQL/SQL-PGQ) — i første
omgang bruges den som Rust-crate direkte i `capture`-binæren, ligesom SQLite i
dag, **ikke** som en selvstændig service. Det betyder ingen ekstra k8s-ressource
(Deployment/Service) til databasen, og ADR-0020s begrundelse for at fravælge en
grafdatabase-*service* står ved magt — det er kun embedded-vurderingen der
ændrer sig.

(`hyfer`-projektet bruger allerede Grafeo via `@grafeo-db/wasm` i browseren —
til `capture`s Rust-backend er det derimod den native Rust-crate der er
relevant, ikke wasm-pakken.)

- [ ] Skriv ny ADR: Grafeo (embedded) frem for SQLite (begrundelse, alternativer
      overvejet, konsekvens for ADR-0020 som dermed skal markeres `Superseded`)
- [ ] Undersøg Grafeos native Rust-crate: API, query-sprog-valg (Cypher/Gremlin/
      GQL), hvordan databasefilen persisteres på disk
- [ ] Design ny datamodel i Grafeo — vurdér om adjacency list + edges-tabel
      (ADR-0021) stadig giver mening, eller om native graf-relationer i Grafeo
      erstatter `parent_id` og `edges`-tabellen
- [ ] Erstat `src/db.rs` (SQLx/SQLite-opsætning) med Grafeo-crate
- [ ] Migrer forespørgsler i `src/routes/nodes.rs`, `src/routes/edges.rs`,
      `src/routes/shares.rs`, `src/routes/groups.rs`, `src/routes/users.rs` samt
      `src/models.rs` til Grafeos query-sprog
- [ ] Skriv migreringsscript: eksporter eksisterende SQLite-data (`nodes`,
      `edges`, brugere, grupper, delinger) og importér i Grafeo
- [ ] Opdater `migrations/`-mappen eller erstat med Grafeos eget skema-værktøj
- [ ] Opdater `Dockerfile` og k8s `pvc.yaml`/`deployment.yaml`s volume-mount-sti
      (databasefilens navn/placering ændrer sig, men PVC-tilgangen fra
      k3s-migrationen genbruges uændret — stadig embedded, stadig én fil)
- [ ] Test-strategi: erstat `#[sqlx::test]` med tilsvarende isoleret
      in-memory/temp-fil-testopsætning for Grafeo (jf. ADR-0020)
- [ ] Verificér GDPR-sletning (ADR-0015: cascade og eksplicit oprydning) stadig
      holder med Grafeos relationsmodel
- [ ] Hold øje med om et fremtidigt behov for delt/multi-proces-adgang opstår
      (ville kræve en selvstændig Grafeo-service, ikke embedded) — ikke et krav
      i dag
