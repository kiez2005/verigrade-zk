import fs from "node:fs";
import path from "node:path";
import crypto from "node:crypto";
import { config } from "../config";

const ipfsCacheDir = path.join(config.dataDir, "ipfs-cache");
fs.mkdirSync(ipfsCacheDir, { recursive: true });

export interface PinResult {
  cid: string;
  provider: "pinata" | "local-ipfs-cache";
  gatewayUrl: string;
}

/**
 * Pins JSON metadata or evidence to Pinata IPFS if PINATA_JWT is configured;
 * otherwise stores deterministically in local IPFS cache so offline demos never break.
 */
export async function pinJsonToIpfs(
  payload: unknown,
  name: string
): Promise<PinResult> {
  const jsonStr = JSON.stringify(payload, null, 2);

  if (config.pinataJwt) {
    try {
      const res = await fetch("https://api.pinata.cloud/pinning/pinJSONToIPFS", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${config.pinataJwt}`,
        },
        body: JSON.stringify({
          pinataMetadata: { name },
          pinataContent: payload,
        }),
      });
      if (res.ok) {
        const data = (await res.json()) as { IpfsHash: string };
        return {
          cid: data.IpfsHash,
          provider: "pinata",
          gatewayUrl: `https://gateway.pinata.cloud/ipfs/${data.IpfsHash}`,
        };
      }
    } catch (err) {
      console.warn("Pinata upload failed, falling back to local IPFS cache:", err);
    }
  }

  const hash = crypto.createHash("sha256").update(jsonStr).digest("hex");
  const cid = `bafylocal${hash.slice(0, 44)}`;
  fs.writeFileSync(path.join(ipfsCacheDir, `${cid}.json`), jsonStr, "utf8");

  return {
    cid,
    provider: "local-ipfs-cache",
    gatewayUrl: `/api/ipfs/${cid}`,
  };
}

export function getLocalIpfsContent(cid: string): string | null {
  const safeCid = path.basename(cid);
  const filePath = path.join(ipfsCacheDir, `${safeCid}.json`);
  if (!fs.existsSync(filePath)) return null;
  return fs.readFileSync(filePath, "utf8");
}
