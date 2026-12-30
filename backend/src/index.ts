import express from "express";
import cors from "cors";
import { config } from "./config";
import { initSchema, seedInitialDataIfEmpty } from "./db";
import { apiRouter } from "./routes";

async function bootstrap() {
  initSchema();
  await seedInitialDataIfEmpty();

  const app = express();
  app.use(cors());
  app.use(express.json({ limit: "10mb" }));

  app.use("/api", apiRouter);

  app.listen(config.port, () => {
    console.log(`\nVeriGrade ZK Backend & Gasless Relayer listening on http://127.0.0.1:${config.port}`);
    console.log(`RPC Endpoint: ${config.rpcUrl}`);
    console.log(`IPFS Mode   : ${config.pinataJwt ? "Pinata Cloud IPFS" : "Local IPFS Cache (Zero-config demo)"}\n`);
  });
}

bootstrap().catch((err) => {
  console.error("Failed to start VeriGrade Backend:", err);
  process.exit(1);
});
