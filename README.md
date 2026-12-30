# VeriGrade ZK — Hệ thống Quản lý & Xác thực Điểm số Học tập trên Blockchain

Hệ thống quản lý và xác thực điểm số/văn bằng đại học thế hệ mới kết hợp **Zero-Knowledge Proof (Circom Groth16)**, **Merkle Tree Batch Anchoring**, **Gasless Meta-Transactions (EIP-712 / ERC-2771)**, **Phúc khảo Đa cấp chống thông đồng**, **Soulbound Token (ERC-5192) + On-chain Bitmap Revocation**, **UUPS Upgradeable Proxy** và chuẩn **W3C Verifiable Credentials 2.0 / OpenCerts**.

---

## Live Deployment — Ethereum Sepolia Testnet (100% Verified on Etherscan)

| Smart Contract | Chức năng | Sepolia Etherscan (Verified ✓) |
| :--- | :--- | :--- |
| **GradeRegistry (UUPS Proxy)** | Lõi quản lý điểm, Merkle Root, Phúc khảo đa cấp, Bitmap & ZK | [0xFd9f...27b5](https://sepolia.etherscan.io/address/0xFd9f304753d4FC5431914e41A12BE06aFfBB27b5#code) |
| **GradeRegistryUpgradeable (Impl)** | Contract logic v1.0.0 phía sau UUPS Proxy | [0x4f0e...05F9](https://sepolia.etherscan.io/address/0x4f0eD7Ae513939ADD08b24F75F4DD8B6C4eE05F9#code) |
| **Groth16Verifier (ZK-SNARK)** | Xác minh bằng chứng Zero-Knowledge GPA (BN254 Pairing) | [0x09Ec...Bf3d](https://sepolia.etherscan.io/address/0x09Ec15D27F711273F8d0385d531FD30EcC22Bf3d#code) |
| **EduForwarder (ERC-2771)** | Trusted Forwarder xác thực chữ ký Gasless EIP-712 (0 ETH) | [0x2942...9a22](https://sepolia.etherscan.io/address/0x2942f5a335091E7e2B94Ba8180FC0aBf562c9a22#code) |
| **AcademicCredentialSBT (ERC-5192)** | Chứng chỉ Soulbound không chuyển nhượng + OpenBadges 3.0 | [0xf71d...410D](https://sepolia.etherscan.io/address/0xf71d2a2c250b1B109D387F6DE59E0e69d5f3410D#code) |
| **InstitutionRegistry** | Danh bạ Đa trường cấp Bộ GD&ĐT (UIT, HUST + Domain DID) | [0x8Abc...3fda](https://sepolia.etherscan.io/address/0x8Abcda2d7418989262176cC47222167B738E3fda#code) |

---

## 1. Cấu trúc thư mục

```text
verigrade-zk/
├── contracts/       # Solidity 0.8.28 + Hardhat + OpenZeppelin v5 Upgradeable + Unit/Fuzz/ZK/Gas Tests
├── zk/              # Circom 2.2 + SnarkJS (Mạch gpa_threshold.circom, Groth16 Trusted Setup)
├── backend/         # Node.js + Express + TypeScript + SQLite (node:sqlite) + ERC-2771 Relayer + Pinata IPFS
├── frontend/        # React 19 + Vite + Tailwind CSS + ethers v6 + Recharts + In-browser WASM ZK Prover
├── docs/            # Tài liệu kiến trúc, sơ đồ Mermaid, Security Audit & bộ câu hỏi bảo vệ báo cáo
└── start-local.ps1  # Script khởi chạy nhanh toàn bộ hệ thống trên máy local
```

---

## 2. Kết quả đo thực nghiệm (Benchmark thật trên EVM)

### Tối ưu chi phí Gas nhập điểm (O(N) → O(1))
| Quy mô lớp | Naive (Từng TX) | Batch Struct On-Chain | **VeriGrade Merkle Root** | **Tiết kiệm vs Naive** |
| :---: | :---: | :---: | :---: | :---: |
| **10 SV** | 910,310 gas | 716,961 gas | **155,728 gas** | **82.89%** |
| **50 SV** | 4,551,550 gas | 3,493,078 gas | **155,740 gas** | **96.58%** |
| **100 SV** | 9,105,488 gas | 6,965,284 gas | **155,740 gas** | **98.29%** |

### Tối ưu chi phí Gas thu hồi chứng chỉ (Mapping Bool → On-Chain Bitmap)
| Số lượng thu hồi | Naive `mapping(uint256 => bool)` | **VeriGrade Bitmap (256/slot)** | **Tiết kiệm** |
| :---: | :---: | :---: | :---: |
| **50 chứng chỉ** | 1,144,402 gas | **177,884 gas** | **84.46%** |
| **100 chứng chỉ** | 2,267,102 gas | **282,049 gas** | **87.56%** |

- **Groth16 ZK-SNARK On-chain Verification**: `234,779 gas` (miễn phí Gas cho nhà tuyển dụng vì gọi dạng `view`).
- **Tốc độ sinh ZK-SNARK Proof trên trình duyệt (WASM)**: ~500ms.

---

## 3. Hướng dẫn chạy Local (Windows PowerShell)

### Cách nhanh nhất (1 lệnh)
Mở PowerShell tại thư mục `verigrade-zk`:
```powershell
.\start-local.ps1
```
Sau đó mở trình duyệt tại **http://localhost:5173**.

### Hoặc chạy thủ công từng terminal
1. **Terminal 1 — Chạy Blockchain Local (Hardhat Node)**:
   ```powershell
   npm run contracts:node
   ```
2. **Terminal 2 — Deploy toàn bộ Smart Contracts + Seed dữ liệu demo**:
   ```powershell
   npm run contracts:deploy:local
   ```
3. **Terminal 3 — Chạy Backend Relayer & Privacy DB**:
   ```powershell
   npm run backend:dev
   ```
4. **Terminal 4 — Chạy Web DApp Frontend**:
   ```powershell
   npm run frontend:dev
   ```

---

## 4. Chạy bộ Kiểm thử & Đo Benchmark

```powershell
# Chạy lại build mạch ZK Circom + Trusted Setup + xuất Groth16Verifier.sol
npm run zk:build

# Chạy toàn bộ 12 bộ test (Core, Gasless 0-ETH, Multi-Approval, SBT ERC-5192, Fuzz, UUPS Upgrade, ZK On-chain, Gas Benchmark)
npm run contracts:test
```

---

## 5. Deploy lên Ethereum Sepolia Testnet (Khi bảo vệ đồ án)

1. Tạo file `contracts/.env` (tham khảo `contracts/.env.example`):
   ```env
   SEPOLIA_RPC_URL=https://eth-sepolia.g.alchemy.com/v2/YOUR_KEY
   DEPLOYER_PRIVATE_KEY=0xYOUR_PRIVATE_KEY
   ETHERSCAN_API_KEY=YOUR_ETHERSCAN_KEY
   ```
2. Chạy deploy:
   ```powershell
   npm --prefix contracts run deploy:sepolia
   ```
3. Tạo file `backend/.env` với `RPC_URL`, các private key tương ứng và `PINATA_JWT` (nếu muốn lưu IPFS thật lên Pinata Cloud).

---

## 6. Kịch bản Demo 5 phút đạt điểm 9–10 trước hội đồng

1. **Tổng quan & Gas Benchmark (`Tab Tổng quan`)**: Trình chiếu 2 biểu đồ so sánh Gas đo thực nghiệm (-98.29% Merkle, -87.56% Bitmap) và bảng Audit Trail on-chain.
2. **Nhập điểm 0 ETH (`Tab Giảng viên`)**: Chỉ cho thầy thấy **Số dư ví Giảng viên = 0.0000 ETH** → Load mẫu 10 SV trên môn `PE012` → Bấm *Ký EIP-712 & Nộp điểm* → Relayer tài trợ Gas đẩy lên chain thành công trong khi ví Giảng viên vẫn còn `0.0000 ETH`.
3. **Chống sửa điểm & Phúc khảo Đa cấp (`Tab Giảng viên` → `Tab Quản trị`)**:
   - Thử nộp điểm đè lên môn đã khóa `NT547` → Smart Contract **Revert (`CourseAlreadyLocked`)**.
   - Chuyển sang tab *Đề xuất Phúc khảo* → Ký EIP-712 đề xuất sửa điểm SV `22520001`.
   - Sang `Tab Quản trị` → Bấm **Bước 2: Trưởng khoa duyệt** → **Bước 3: Phòng Đào tạo phê duyệt cuối** → Merkle Root tự cập nhật version mới kèm Audit Trail.
4. **Ẩn môn học & Bắt giả mạo (`Tab Sinh viên` → `Tab Xác thực Công khai`)**:
   - Tại `Tab Sinh viên`, bỏ tick ẩn môn `PE012` → Bấm *Kiểm thử trên Verifier* → Hiện **4 lớp kiểm định XANH chuẩn OpenCerts** (1 môn được ẩn chọn lọc).
   - Bấm nút **Demo Giả mạo (+0.10 điểm)** → Hệ thống lập tức báo **ĐỎ TAMPERED!**.
5. **Cú chốt ZK-SNARK On-Chain (`Tab Sinh viên` → `Tab Xác thực Công khai`)**:
   - Chọn SV `22520001` (GPA thật 3.68) → Chọn ngưỡng `≥ 3.80` → Mạch Circom **chặn tạo proof** (không thể gian lận).
   - Chọn ngưỡng `≥ 3.20` → Sinh **Groth16 ZK Proof trong ~500ms ngay trên trình duyệt** → Gửi sang `Tab Xác thực Công khai` → Bấm **Verify On-Chain (`Groth16Verifier.sol`)** → Hiện **XÁC THỰC THÀNH CÔNG GPA ≥ 3.20 (GPA thật ẩn hoàn toàn)** → Bấm **Thử giả mạo nâng ngưỡng 3.50** → Smart Contract lập tức **TỪ CHỐI**.
