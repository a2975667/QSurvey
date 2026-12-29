import { Collection, connect, Connection, Types } from 'mongoose';
import { QUESTIONS_COLLECTION } from '../questions/schemas/constants';
import { EXAMPLE_SURVEYS } from './example-surveys';
import { resolveDatabaseConfig, DatabaseConfigurationError } from '../config/database-config';

const insertIfMissing = (
  collection: Collection,
  { _id, ...fields }: { _id: string; [field: string]: unknown },
) =>
  collection.updateOne(
    { _id: new Types.ObjectId(_id) },
    { $setOnInsert: fields },
    { upsert: true },
  );

// Adds the examples that are missing and returns their titles.
export async function seedExamples(connection: Connection): Promise<string[]> {
  const surveys = connection.collection('surveys');
  const questions = connection.collection(QUESTIONS_COLLECTION);
  const added: string[] = [];

  for (const example of EXAMPLE_SURVEYS) {
    if (await surveys.findOne({ _id: new Types.ObjectId(example._id) })) {
      continue;
    }
    for (const question of example.questions) {
      await insertIfMissing(questions, question);
    }
    // The survey goes in last, so rerunning finishes an interrupted run.
    const result = await insertIfMissing(surveys, {
      ...example,
      questions: example.questions.map(({ _id }) => new Types.ObjectId(_id)),
      // Must be stored: the project list query fails on surveys without it.
      collaborators: [],
    });
    if (result.upsertedCount === 1) added.push(example.title);
  }

  return added;
}

async function main() {
  // Production takes runtime environment variables only, just like AppModule.
  if (process.env.NODE_ENV !== 'production') {
    try {
      process.loadEnvFile('.env.development');
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== 'ENOENT') {
        throw new DatabaseConfigurationError('Could not load .env.development.');
      }
    }
  }
  const { uri } = resolveDatabaseConfig(
    process.env.DB_PROVIDER,
    process.env.MONGO_URI,
  );
  const { connection } = await connect(uri);
  try {
    const added = await seedExamples(connection);
    console.log(
      added.length > 0
        ? `Added: ${added.join(', ')}`
        : 'All example surveys are already installed.',
    );
  } finally {
    await connection.close();
  }
}

if (require.main === module) {
  main().catch((error) => {
    if (error instanceof DatabaseConfigurationError) {
      console.error(error.message);
    } else {
      // Driver messages may contain connection-string details. Keep a safe
      // error class and numeric server code for diagnosis without the URI.
      const errorName = error instanceof Error && /^[A-Za-z][A-Za-z0-9]*Error$/.test(error.name)
        ? error.name
        : 'Error';
      const code = typeof error?.code === 'number' ? ` (code ${error.code})` : '';
      console.error(`Example survey installation failed: ${errorName}${code}.`);
    }
    process.exitCode = 1;
  });
}
