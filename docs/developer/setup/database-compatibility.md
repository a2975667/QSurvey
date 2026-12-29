# Database provider configuration and verification

QSurvey uses one Mongoose connection, one set of models and one application
service implementation for both database providers. Select the provider
explicitly, rather than inferring it from the hostname:

| Setting | MongoDB (default) | Azure DocumentDB |
|---|---|---|
| `DB_PROVIDER` | `mongodb`, or omit | `azure-documentdb` |
| `MONGO_URI` | Your existing full MongoDB URI | The full MongoDB-protocol connection string issued for the target Azure DocumentDB account |

The server validates the URI with the installed MongoDB driver's parser and passes
the original string unchanged to Mongoose. Invalid settings produce a field-name
error without exposing the supplied values. Keep the provider-issued TLS,
authentication, retry and other query options intact. No provider-specific
connection behavior is assumed. Production reads runtime variables and uses
deployment secret references for credentials; neither the server nor the seed
script reads development env files in production.

## Run the same integration scenario against each provider

Use separate, explicitly provisioned nonproduction test databases whose names
begin with `qsurvey_compat_`. The test refuses to use the application's ambient
`MONGO_URI` or any other database name. A database name is an additional guard,
not a substitute for ensuring that the deployment and credentials belong to a
disposable test environment. The credentials must allow index creation, ordinary
read/write operations and sessions; production credentials must never be used.

From `server/`, inject `QSURVEY_COMPAT_MONGO_URI` from an approved secret source,
then run the command for the desired provider. The sample local URI below is
only for a new disposable MongoDB replica set initialized as rs0:

```sh
npm ci
npm run build
QSURVEY_COMPAT_PROVIDER=mongodb \
QSURVEY_COMPAT_MONGO_URI='mongodb://127.0.0.1:27017/qsurvey_compat_local?replicaSet=rs0&directConnection=true' \
node --test test/db-compat.integration.cjs

# QSURVEY_COMPAT_MONGO_URI already injected with a nonproduction Azure URI:
QSURVEY_COMPAT_PROVIDER=azure-documentdb \
node --test test/db-compat.integration.cjs
```

The native Node test boots the compiled Nest application using its production
module loader and connection factory, creates and independently reads back
the declared response indexes, calls the actual
survey, text-question, response and cloning services, checks persisted
identifiers and counts, and exercises cleanup after a deliberately missing
second source question. It removes only run-owned records by exact IDs. It
does not drop the database, remove indexes, provision Azure resources or
change production settings.

## CI and deployment

A shared GitHub Actions workflow runs the same scenario in two independent
parallel jobs. Both explicitly check out and verify the same GitHub candidate
SHA, including the PR merge candidate on pull requests, and install the same
locked dependencies and Node 24.22.2 runtime:

- A pinned disposable MongoDB 7.0.26 single-member replica set exercises the
  normal retryable-write and transaction paths. The fixture starts a local
  mongod, initializes the replica set, waits for a writable primary, runs the
  shared scenario, and removes the container and anonymous volumes.
- The official DocumentDB Local image uses the same MongoDB protocol and the
  `azure-documentdb` app configuration. It is pinned to the stable 1.0 series
  patch `pg17-1.0.1` (immutable [published manifest digest](https://github.com/documentdb/documentdb/pkgs/container/documentdb%2Fdocumentdb-local/1537487216?tag=pg17-1.0.1)).
  The [official development-loop instructions](https://learn.microsoft.com/en-us/azure/documentdb/development-loop)
  recommend the local image for CI. Both jobs test the same compiled application,
  same schema and same fixture scenario. Only provider/connection configuration
  differs. DocumentDB Local receives an independently generated ephemeral username and
  password, binds to
  loopback, disables usage telemetry and is removed with its anonymous volumes
  even after a failed test. Its fixture URI uses the official self-signed TLS
  option on loopback only; no app or production TLS setting is modified.
  An authenticated protocol ping must succeed within two minutes before the
  scenario starts. No cloud credential is required.

The shared workflow runs for pull requests and main pushes; for deploy-marked
main pushes, only the deployment workflow calls it so the engine checks are
not duplicated. The existing Cloud Run deploy job is dependent on success
of both engine jobs for its own exact candidate. Failure or cancellation
prevents deployment. Keep both engine job results required for merge using
the repository's existing review and branch-protection process. No protection
settings or Azure production deployment are changed by the workflow.

Both disposable CI engines have no persistent cloud database charge. They
consume ordinary GitHub-hosted runner minutes. Neither provisions managed Azure
infrastructure, grants access, or reads Azure secrets.

## Separate managed Azure DocumentDB verification

DocumentDB Local verifies the open-source engine and MongoDB wire operations.
It does not reproduce managed Azure's deployment topology, account-level access,
network or service-specific behavior. Before declaring a managed Azure release
compatible, use the same native test command above with an explicitly authorized
nonproduction Azure DocumentDB endpoint and its provider-issued URI injected
from a secure source. Keep every provider-issued TLS/authentication option;
never use the disposable local TLS exception for that endpoint. Record the
actual service configuration and results. This manual check is separate from
ordinary CI and requires no recurring hosted test cluster.

## Version matrix

Record the Node runtime, Mongoose and resolved driver versions, actual database
version, provider and execution result for each run. The test reports versions
without the URI; record the pinned local engine image version separately from its emulated MongoDB
wire version. For managed Azure, record the account's configured compatibility
version from its control plane when `buildInfo` alone is insufficient.

| Provider | Runtime stack | Actual database version | Evidence |
|---|---|---|---|
| MongoDB | Node 24.24.0, Mongoose 9.13.6, MongoDB driver 7.9.1 | MongoDB 7.0.26 replica-set scenario awaits CI | The isolated development runtime could not start MongoDB 8.0.17 (CPU topology information unavailable) or MongoDB 7.0.26 (startup operation not permitted). All 275 server tests, the build and compressed request parsing passed. The first CI MongoDB container became healthy, but Jest could not parse the ESM htmlparser2 dependency before app boot. The native runner subsequently reached MongoDB on CI run 52621254187 but the standalone engine rejected retryable writes; the replica-set correction awaits a new CI result. |
| DocumentDB Local | Same application stack | Stable pg17-1.0.1, pinned image | Passed the shared native operation scenario in CI run 52621254187; the credential-construction correction awaits re-verification. |
| Managed Azure DocumentDB | Same application stack | Not verified | Separate manual run requires an explicitly authorized nonproduction endpoint. Record actual managed-service compatibility evidence before declaring managed support. |

The target is the product described by the [Azure DocumentDB compatibility
matrix](https://learn.microsoft.com/azure/documentdb/compatibility-query-language).
This does not establish compatibility with other Azure database offerings. The
repository does not introduce a second persistence layer or use server-level
bulk operations to implement the provider switch.
