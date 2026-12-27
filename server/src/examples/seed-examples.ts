import { Collection, connect, Connection, Types } from 'mongoose';
import { QUESTIONS_COLLECTION } from '../questions/schemas/constants';
import { EXAMPLE_SURVEYS } from './example-surveys';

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
  const { connection } = await connect(process.env.MONGO_URI);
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
    console.error(error);
    process.exitCode = 1;
  });
}
