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
only for a new disposable MongoDB:

```sh
npm ci
QSURVEY_COMPAT_PROVIDER=mongodb \
QSURVEY_COMPAT_MONGO_URI=mongodb://127.0.0.1:27017/qsurvey_compat_local \
npx --no-install jest --config test/jest-db-compat.json --runInBand

# QSURVEY_COMPAT_MONGO_URI already injected with a nonproduction Azure URI:
QSURVEY_COMPAT_PROVIDER=azure-documentdb \
npx --no-install jest --config test/jest-db-compat.json --runInBand
```

The test boots the real Nest application using its connection factory, creates
and independently reads back the declared response indexes, calls the actual
survey, text-question, response and cloning services, checks persisted
identifiers and counts, and exercises cleanup after a deliberately missing
second source question. It removes only run-owned records by exact IDs. It
does not drop the database, remove indexes, provision Azure resources or
change production settings.

A pull request also runs this same scenario against a pinned disposable MongoDB
7.0.26 service on a separate GitHub Actions test job. The standalone MongoDB
service exercises the unsupported-transaction fallback; a replica-set connection
can run the same scenario to exercise actual transaction rollback. The
Azure DocumentDB scenario must be run separately against a nonproduction
endpoint. Do not use a skipped test or a MongoDB-only test to claim Azure
compatibility.

## Version matrix

Record the Node runtime, Mongoose and resolved driver versions, actual database
version, provider and execution result for each run. The test reports versions
without the URI; record the Azure account's configured compatibility version
from its control plane when `buildInfo` alone is insufficient.

| Provider | Runtime stack | Actual database version | Evidence |
|---|---|---|---|
| MongoDB | Node 24.24.0, Mongoose 9.13.6, MongoDB driver 7.9.1 | No live local database established | The isolated development runtime could not start MongoDB 8.0.17 (CPU topology information unavailable) or MongoDB 7.0.26 (startup operation not permitted). All 275 server tests, the build and compressed request parsing passed; the actual database scenario awaits the disposable CI integration result. |
| Azure DocumentDB | Same application stack | Not verified | No authorized nonproduction Azure endpoint is configured for this test. Run the shared scenario and record actual compatibility evidence before declaring support. |

The target is the product described by the [Azure DocumentDB compatibility
matrix](https://learn.microsoft.com/azure/documentdb/compatibility-query-language).
This does not establish compatibility with other Azure database offerings. The
repository does not introduce a second persistence layer or use server-level
bulk operations to implement the provider switch.
