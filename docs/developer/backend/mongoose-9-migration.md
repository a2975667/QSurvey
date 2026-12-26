# Server migration from Mongoose 7 to 9

PR #112 upgrades the direct Mongoose dependency from 7.8.13 to 9.13.6 and its MongoDB driver from 5.9.2 to 7.9.1. The production dependency audit also required sanitize-html 2.18.1 → 2.19.0 and domutils 4.0.2 → 4.1.2. Mongoose 9 requires Node.js 20.19.0 or later. Use the narrower supported Node range in server/package.json for QSurvey.

## Changes in QSurvey

Paths below are relative to server/src at the migration head.

- questions/questions.service.ts:64, response/user-response.service.ts:1890, surveys/surveys.service.ts:3694 and users/users.service.ts:76 replace findByIdAndRemove with findByIdAndDelete. The filter remains the document ID. The corresponding mock methods changed in questions/questions.service.spec.ts:13, response/__tests__/duplicate-guard.integration.spec.ts:136 and users/users.service.spec.ts:15.
- questions/qv/qv.service.ts:91 and questions/qvplus/qvplus.service.ts:76 retain an existing BSON ObjectId when inserting the saved question reference. The fallback constructs one from String(id), which compiles when Mongoose types narrow the alternate branch to never. A valid hex string yields the same BSON value. Both services already call id.toString() earlier, so a missing saved ID still fails there. External ID representation is unchanged. See [the identifier audit](https://github.com/a2975667/QSurvey/issues/114).

## Upstream changes relevant to downstream callers

When upgrading from 7, replace findOneAndRemove/findByIdAndRemove with their Delete equivalents. Replace count with countDocuments for filtered counts. Document.deleteOne() returns a query; await its deletion result. Replace rawResult with includeResultMetadata when the caller needs driver metadata. Replace overwrite updates with replaceOne or findOneAndReplace. Driver 6 removed the 12-character string ObjectId constructor shortcut and legacy TLS options such as sslCA; use valid 24-character hex identifiers and supported TLS settings. [Mongoose 8 migration guide](https://mongoosejs.com/docs/migrating_to_8.html)

For Mongoose 9, prefer returnDocument: 'after' or 'before' over new or returnOriginal. Convert callback-style pre middleware to synchronous, promise-returning or async functions. Explicitly opt in with updatePipeline when passing an update pipeline. Construct ObjectIds with new. These are downstream review points; the six production edits above describe this release's application changes. [Mongoose 9 migration guide](https://mongoosejs.com/docs/migrating_to_9.html)

## Verification

The server built, all 255 server Jest tests and the request-parsing check passed, and the production npm audit returned zero findings. Copilot's review flagged the limits of mocked database tests. Azure DocumentDB documents findAndModify support, relevant to findByIdAndDelete, but that command listing alone does not verify the driver's options, authentication, or end-to-end behavior on a live backend. Live MongoDB and Azure DocumentDB compatibility remains unverified by these tests. [Azure DocumentDB compatibility matrix](https://learn.microsoft.com/azure/documentdb/compatibility-query-language) · [Provider integration issue](https://github.com/a2975667/QSurvey/issues/113)
