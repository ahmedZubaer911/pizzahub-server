import { MongoClient } from "mongodb";

let client;
let database;

export const connectDB = async () => {
  try {
    const uri = process.env.MONGODB_URI;
    const dbName = process.env.DB_NAME;

    if (!uri || !dbName) {
      throw new Error("MONGODB_URI or DB_NAME is missing");
    }

    client = new MongoClient(uri);
    await client.connect();

    database = client.db(dbName);

    console.log("MongoDB Connected Successfully!");
    return database;
  } catch (error) {
    console.error("MongoDB Connection Failed:", error);
    throw error;
  }
};

export const getDB = () => {
  if (!database) throw new Error("Database is not connected");
  return database;
};

export const getMongoClient = () => {
  if (!client) throw new Error("MongoDB client is not connected");
  return client;
};
