import { resolveDatabaseConfig, DatabaseConfigurationError } from './database-config';
import { mongo } from 'mongoose';

const localUri = 'mongodb://localhost:27017/qv_db?retryWrites=false&authSource=admin';
const atlasUri =
  'mongodb+srv://user:password@cluster.example.test/qv_db?retryWrites=true&w=majority';
const azureUri =
  'mongodb+srv://user:password@cluster.example.test/qv_db?tls=true&retryWrites=false';

describe('resolveDatabaseConfig', () => {
  it.each([
    [undefined, localUri, 'mongodb'],
    ['mongodb', atlasUri, 'mongodb'],
    ['azure-documentdb', azureUri, 'azure-documentdb'],
  ])('preserves URI/options byte for byte for provider %s', (provider, uri, expected) => {
    const resolved = resolveDatabaseConfig(provider, uri);
    expect(resolved).toEqual({ provider: expected, uri });
    const actualOptions = new mongo.MongoClient(resolved.uri).options;
    const originalOptions = new mongo.MongoClient(uri).options;
    expect(actualOptions.dbName).toBe(originalOptions.dbName);
    expect(actualOptions.retryWrites).toBe(originalOptions.retryWrites);
    expect(actualOptions.tls).toBe(originalOptions.tls);
    expect(actualOptions.writeConcern).toEqual(originalOptions.writeConcern);
    expect(actualOptions.credentials?.source).toBe(originalOptions.credentials?.source);
  });

  it.each([
    ['', localUri, 'DB_PROVIDER'],
    ['unknown-sentinel', localUri, 'DB_PROVIDER'],
    [null, localUri, 'DB_PROVIDER'],
    [undefined, undefined, 'MONGO_URI'],
    ['mongodb', '', 'MONGO_URI'],
    ['azure-documentdb', '   ', 'MONGO_URI'],
    ['azure-documentdb', undefined, 'MONGO_URI'],
    ['mongodb', 42, 'MONGO_URI'],
    ['mongodb', 'https://user:sentinel-credential@example.test/db', 'MONGO_URI'],
    ['azure-documentdb', 'mongodb://user:sentinel-credential@example.test:bad/db', 'MONGO_URI'],
    ['mongodb', 'mongodb://user:password@example.test/db?unknown=sentinel-query', 'MONGO_URI'],
    ['mongodb', 'mongodb://', 'MONGO_URI'],
  ])('rejects an invalid configuration without echoing any input (%#)', (provider, uri, field) => {
    try {
      resolveDatabaseConfig(provider, uri);
      throw new Error('Expected configuration validation to fail');
    } catch (error) {
      expect(error).toBeInstanceOf(DatabaseConfigurationError);
      expect(error.message).toContain(field);
      expect(error.message).not.toMatch(/sentinel|password|example\.test|mongodb:\/\//);
      expect(error.cause).toBeUndefined();
    }
  });
});
