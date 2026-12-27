import { Types } from 'mongoose';
import { EXAMPLE_SURVEYS } from './example-surveys';
import { seedExamples } from './seed-examples';

const createDatabase = () => {
  const surveys = new Map<string, any>();
  const questions = new Map<string, any>();
  const collections = { surveys, questions };
  const connection: any = {
    collection: (name: keyof typeof collections) => ({
      findOne: async ({ _id }) => collections[name].get(_id.toString()) ?? null,
      updateOne: async ({ _id }, { $setOnInsert }, { upsert }) => {
        if (upsert && !collections[name].has(_id.toString())) {
          collections[name].set(_id.toString(), { _id, ...$setOnInsert });
          return { upsertedCount: 1 };
        }
        return { upsertedCount: 0 };
      },
    }),
  };
  return { connection, surveys, questions };
};

const expectAllInstalled = ({
  surveys,
  questions,
}: ReturnType<typeof createDatabase>) => {
  for (const example of EXAMPLE_SURVEYS) {
    expect(surveys.get(example._id)).toMatchObject({
      collaborators: [],
      questions: example.questions.map(({ _id }) => new Types.ObjectId(_id)),
    });
    for (const { _id, type } of example.questions) {
      expect(questions.get(_id)).toMatchObject({ type });
    }
  }
};

describe('seedExamples', () => {
  it('adds every example with its questions and no collaborators', async () => {
    const database = createDatabase();

    const added = await seedExamples(database.connection);

    expect(added).toEqual(EXAMPLE_SURVEYS.map(({ title }) => title));
    expectAllInstalled(database);
  });

  it('reports only the winner when two seeders race', async () => {
    const database = createDatabase();
    const results = await Promise.all([
      seedExamples(database.connection),
      seedExamples(database.connection),
    ]);
    expect(results.flat().sort()).toEqual(EXAMPLE_SURVEYS.map(x => x.title).sort());
    expectAllInstalled(database);
  });

  it('keeps local changes to installed examples', async () => {
    const { connection, surveys, questions } = createDatabase();
    const [example] = EXAMPLE_SURVEYS;
    await seedExamples(connection);
    surveys.get(example._id).title = 'Edited title';
    questions.delete(example.questions[0]._id);

    expect(await seedExamples(connection)).toEqual([]);

    expect(surveys.get(example._id).title).toBe('Edited title');
    expect(questions.has(example.questions[0]._id)).toBe(false);
  });

  it('finishes an interrupted run', async () => {
    const database = createDatabase();
    jest.spyOn(database.questions, 'set').mockImplementationOnce(() => {
      throw new Error('connection lost');
    });
    await expect(seedExamples(database.connection)).rejects.toThrow(
      'connection lost',
    );

    await seedExamples(database.connection);

    expectAllInstalled(database);
  });
});
