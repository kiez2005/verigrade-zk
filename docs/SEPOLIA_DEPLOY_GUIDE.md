# Hướng dẫn Deploy & Verify VeriGrade ZK lên Ethereum Sepolia Testnet

Chỉ cần **1 ví MetaMask test duy nhất** (miễn phí, khoảng `0.03 – 0.05 Sepolia ETH`) là bạn có thể triển khai trọn bộ **5 Smart Contracts**, verify source code có dấu tích xanh trên **Sepolia Etherscan**, và chạy Web DApp kết nối thật 100% với Sepolia!

---

## Bước 1: Chuẩn bị 3 tài khoản/key miễn phí (Mất ~5 phút)

### 1.1 Tạo ví MetaMask riêng cho đồ án & xin Sepolia ETH miễn phí
> **Lưu ý bảo mật:** Luôn tạo 1 tài khoản MetaMask mới chuyên dùng cho Testnet — **tuyệt đối không dùng ví chứa tiền thật**.

1. Mở MetaMask → Tạo tài khoản mới (VD: `VeriGrade Deployer`) → Bật mạng **Sepolia**.
2. Copy địa chỉ ví `0x...` và lấy **Sepolia ETH miễn phí** (~0.05 ETH là dư dùng) tại 1 trong các faucet uy tín sau:
   - **Google Cloud Web3 Faucet** (dễ nhất, đăng nhập Google là nhận ngay `0.05 Sepolia ETH` mỗi ngày): https://cloud.google.com/application/web3/faucet/ethereum/sepolia
   - **Alchemy Sepolia Faucet**: https://www.alchemy.com/faucets/ethereum-sepolia
   - **Ethereum Sepolia PoW Faucet** (không cần đăng nhập, chạy trình duyệt ~2 phút là có ETH): https://sepolia-faucet.pk910.de/
3. Lấy Private Key ví test trong MetaMask: bấm `⋮` → **Account details** → **Show private key** → thêm tiền tố `0x` ở đầu nếu chưa có.

### 1.2 Lấy Sepolia RPC URL miễn phí (Alchemy)
1. Đăng ký miễn phí tại https://dashboard.alchemy.com/
2. Bấm **Create new app** → Chọn mạng **Ethereum → Ethereum Sepolia**.
3. Copy đường dẫn HTTPS RPC dạng:
   `https://eth-sepolia.g.alchemy.com/v2/YOUR_API_KEY`

### 1.3 Lấy Etherscan API Key miễn phí (để Verify Source Code)
1. Đăng ký miễn phí tại https://etherscan.io/register
2. Vào **API Dashboard** (https://etherscan.io/apidashboard) → bấm **+ Add** → Copy **API Key Token**.
   *(Etherscan API v2 dùng chung 1 API key duy nhất cho cả Ethereum Mainnet và Sepolia Testnet).*

### 1.4 *(Tùy chọn)* Lấy Pinata IPFS JWT miễn phí (lưu minh chứng & SBT metadata lên IPFS thật)
1. Đăng ký miễn phí tại https://app.pinata.cloud/
2. Vào **API Keys** → **New Key** → bật quyền `pinJSONToIPFS` → copy chuỗi **JWT**.
   *(Nếu bỏ trống, hệ thống tự động dùng Local IPFS Cache nên vẫn chạy bình thường).*

---

## Bước 2: Cấu hình file `.env`

Mở PowerShell tại `C:\Users\Trung\.gemini\antigravity\scratch\verigrade-zk`:

```powershell
Copy-Item contracts\.env.example contracts\.env
Copy-Item backend\.env.example backend\.env
Copy-Item frontend\.env.example frontend\.env
```

Sau đó mở 3 file vừa tạo và điền key của bạn:
- **`contracts/.env`**: Điền `SEPOLIA_RPC_URL`, `DEPLOYER_PRIVATE_KEY`, `ETHERSCAN_API_KEY`.
- **`backend/.env`**: Điền `RPC_URL` (giống `SEPOLIA_RPC_URL`), `DEPLOYER_PRIVATE_KEY` (giống trên), và `PINATA_JWT` (nếu có).
- **`frontend/.env`**: Điền `VITE_RPC_URL` (giống `SEPOLIA_RPC_URL`).

---

## Bước 3: Kiểm tra Pre-Flight trước khi Deploy

```powershell
npm run sepolia:check
```

Lệnh này kiểm tra kết nối RPC Sepolia (`Chain ID 11155111`), số dư ETH của ví Deployer, ví Trưởng khoa tự suy ra (để cơ chế chống tự duyệt hoạt động thật), và Etherscan API key mà **chưa tốn 1 đồng Gas nào**.

---

## Bước 4: Deploy toàn bộ 5 Smart Contracts lên Sepolia Testnet

```powershell
npm run sepolia:deploy
```

Script sẽ tự động làm toàn bộ mọi thứ (mất ~1–2 phút do chờ block Sepolia):
1. Tự chuyển `0.004 Sepolia ETH` sang ví **Trưởng khoa (`Dean`)** riêng biệt để quy trình phúc khảo đa cấp (chống tự duyệt) hoạt động thật 100% trên Sepolia.
2. Deploy 5 hợp đồng:
   - `InstitutionRegistry` (Đa trường + Domain DID)
   - `EduForwarder` (ERC-2771 Gasless EIP-712)
   - `Groth16Verifier` (ZK-SNARK BN254 Verifier)
   - `GradeRegistryUpgradeable` (UUPS ERC-1967 Proxy + Implementation)
   - `AcademicCredentialSBT` (Soulbound Token ERC-5192)
3. Seed sẵn 2 trường (`UIT`, `HUST`), 3 học phần (`NT547`, `CS112`, `PE012`), Merkle Roots, Poseidon GPA Commitments, và 2 chứng chỉ Soulbound NFT.
4. Tự động cập nhật `deployment.json` & `abis.json` cho cả `backend/` và `frontend/` (kèm `explorerBaseUrl: "https://sepolia.etherscan.io"` để toàn bộ giao diện tự hiển thị link bấm trực tiếp sang Etherscan!).

---

## Bước 5: Verify Source Code lên Sepolia Etherscan (Dấu tích xanh)

Chờ ~20 giây sau bước Deploy để Etherscan index bytecode, rồi chạy đúng 1 lệnh:

```powershell
npm run sepolia:verify
```

Script tự động verify tất cả 5 contract (kể cả liên kết **UUPS Proxy ↔ Implementation** để hiện tab *Read as Proxy / Write as Proxy* trên Etherscan!) và in ra bảng link Etherscan dạng:
- `https://sepolia.etherscan.io/address/0x...#code`

---

## Bước 6: Khởi chạy Web DApp kết nối Live với Sepolia Testnet

```powershell
.\start-sepolia.ps1
```

Mở **http://localhost:5173**:
- Góc phải **Trạng thái Mạng Live** sẽ hiển thị `Chain #11155111` (Sepolia).
- Phần **Địa chỉ Smart Contracts On-Chain** và **Audit Trail** đều có link bấm thẳng sang **Sepolia Etherscan**!
- Bạn có thể bấm demo **Giảng viên 0 ETH ký EIP-712 nộp điểm** ngay trên Sepolia → Relayer trả Sepolia ETH → bấm thẳng vào **TX Hash** để mở giao dịch thật trên Sepolia Etherscan cho giảng viên xem!
