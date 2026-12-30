import { ethers } from "ethers";

export interface GradeLeafInput {
  studentIdHash: string;
  courseKey: string;
  scoreScaled: number;
  salt: string;
}

export function computeGradeLeaf(input: GradeLeafInput): string {
  const abiCoder = ethers.AbiCoder.defaultAbiCoder();
  const inner = ethers.keccak256(
    abiCoder.encode(
      ["bytes32", "bytes32", "uint16", "bytes32"],
      [input.studentIdHash, input.courseKey, input.scoreScaled, input.salt]
    )
  );
  return ethers.keccak256(inner);
}

function hashPair(a: string, b: string): string {
  return a.toLowerCase() <= b.toLowerCase()
    ? ethers.solidityPackedKeccak256(["bytes32", "bytes32"], [a, b])
    : ethers.solidityPackedKeccak256(["bytes32", "bytes32"], [b, a]);
}

export class MerkleTreeBuilder {
  public readonly leaves: string[];
  public readonly layers: string[][];

  constructor(leaves: string[]) {
    if (leaves.length === 0) throw new Error("Cannot build Merkle tree from empty leaves");
    this.leaves = [...leaves];
    this.layers = [this.leaves];

    let current = this.leaves;
    while (current.length > 1) {
      const next: string[] = [];
      for (let i = 0; i < current.length; i += 2) {
        if (i + 1 < current.length) {
          next.push(hashPair(current[i], current[i + 1]));
        } else {
          next.push(current[i]);
        }
      }
      this.layers.push(next);
      current = next;
    }
  }

  get root(): string {
    return this.layers[this.layers.length - 1][0];
  }

  getProof(leaf: string): string[] {
    let idx = this.leaves.findIndex((l) => l.toLowerCase() === leaf.toLowerCase());
    if (idx === -1) throw new Error("Leaf not found in Merkle tree");

    const proof: string[] = [];
    for (let layerIdx = 0; layerIdx < this.layers.length - 1; layerIdx++) {
      const layer = this.layers[layerIdx];
      const pairIdx = idx % 2 === 0 ? idx + 1 : idx - 1;
      if (pairIdx < layer.length) {
        proof.push(layer[pairIdx]);
      }
      idx = Math.floor(idx / 2);
    }
    return proof;
  }
}

export function buildCourseMerkle(
  courseKey: string,
  entries: Array<{ studentId: string; scoreScaled: number; salt?: string }>
) {
  const normalized = entries.map((e) => {
    const studentIdHash = ethers.keccak256(ethers.toUtf8Bytes(e.studentId.trim()));
    const salt = e.salt || ethers.hexlify(ethers.randomBytes(32));
    const leaf = computeGradeLeaf({
      studentIdHash,
      courseKey,
      scoreScaled: e.scoreScaled,
      salt,
    });
    return {
      studentId: e.studentId.trim(),
      studentIdHash,
      scoreScaled: e.scoreScaled,
      salt,
      leaf,
    };
  });

  const tree = new MerkleTreeBuilder(normalized.map((n) => n.leaf));
  return {
    root: tree.root,
    entries: normalized.map((n) => ({
      ...n,
      proof: tree.getProof(n.leaf),
    })),
  };
}
