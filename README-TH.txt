วิธีอัปโหลด (ไฟล์ทั้งหมดในชุดนี้)

1-BondLingua  -> repo BondLingua (bondlingua.com)
  1) ลบไฟล์ "index (1).html" และ "index (2).html" ใน repo
  2) Add file > Upload files แล้วลาก 3 ไฟล์นี้เข้าไปพร้อมกัน: index.html, statement.html, portfolio.html > Commit

2-samsen-EngACE  -> repo ของเว็บ samsen-engace (engace.bondlingua.com)
  เปิดโฟลเดอร์ 2-samsen-EngACE แล้ว "ลากโฟลเดอร์" functions, public, tools ทั้ง 3 โฟลเดอร์
  ไปวางในหน้า Upload files ของ repo (ลากทั้งโฟลเดอร์ ไม่ใช่ไฟล์เดี่ยว เพื่อให้ไฟล์ลงตำแหน่งเดิม) > Commit
  ไฟล์ที่ถูกแทน:
    functions/api/[[path]].js
    public/demo.html
    public/v1.1/demo.html
    tools/demo-layer.js
  ผล: AI check ในเดโม v1.1 และ v1.2 ไม่จำกัดจำนวน (ถึงวันที่ตั้งไว้ใน DEMO_AI_UNTIL)

ก่อน/หลังอัปโหลด
  - ใน Cloudflare Pages > Settings > Variables: ถ้ามี DEMO_AI_PER_DAY หรือ DEMO_AI_DAY_CAP ให้ลบออก
  - ตั้งวงเงินสูงสุด (spend limit) ของ API key ที่ใช้กับเดโมใน Claude Console
  - เปิดหน้าเดโม: ถ้าข้อความ "10 left today" หายไป แปลว่าไม่จำกัดแล้ว
