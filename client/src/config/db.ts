import { MongoClient } from 'mongodb';
import 'dotenv/config';

const client = new MongoClient(`mongodb://${process.env.DB_USERNAME}:${process.env.DB_PASSWORD}@ac-5o0pdtc-shard-00-00.kawiou8.mongodb.net:27017,ac-5o0pdtc-shard-00-01.kawiou8.mongodb.net:27017,ac-5o0pdtc-shard-00-02.kawiou8.mongodb.net:27017/?ssl=true&replicaSet=atlas-bacqjm-shard-0&authSource=admin`);

export async function connectToMongoDB() {
  try {
    await client.connect();
    console.log("You successfully connected to MongoDB!");
    return client;
  } catch (err) {
    console.dir(err);
  }
}

export const db = client.db('railwayDB');