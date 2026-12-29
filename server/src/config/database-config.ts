import { mongo } from 'mongoose';

export type DatabaseProvider = 'mongodb' | 'azure-documentdb';

export class DatabaseConfigurationError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'DatabaseConfigurationError';
  }
}

/**
 * Both providers use the same MongoDB protocol and Mongoose connection path.
 * Validate with the actual MongoDB driver's URI parser without connecting.
 */
export function resolveDatabaseConfig(
  configuredProvider: unknown,
  configuredUri: unknown,
): { provider: DatabaseProvider; uri: string } {
  const provider = configuredProvider === undefined ? 'mongodb' : configuredProvider;
  if (provider !== 'mongodb' && provider !== 'azure-documentdb') {
    throw new DatabaseConfigurationError(
      'DB_PROVIDER must be mongodb or azure-documentdb.',
    );
  }

  if (typeof configuredUri !== 'string' || configuredUri.trim() === '') {
    throw new DatabaseConfigurationError('MONGO_URI is required.');
  }

  try {
    // Construction parses URI and options synchronously, without DNS or I/O.
    new mongo.MongoClient(configuredUri);
  } catch {
    // The driver's parse exception can contain the original URI or its options.
    throw new DatabaseConfigurationError(
      'MONGO_URI must be a valid MongoDB connection string.',
    );
  }

  // Do not override TLS, retries, transaction behavior, or any supplied options.
  return { provider, uri: configuredUri };
}
