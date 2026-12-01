require("dotenv").config();
const express = require("express");
const helmet = require("helmet");
const rateLimit = require("express-rate-limit");
const nodemailer = require("nodemailer");
const path = require("path");

const app = express();app.use(express.static("public"));
app.use(helmet({ contentSecurityPolicy: false }));
app.use(express.json({ limit: "12kb" }));
app.use(express.static(path.join(__dirname, "public")));

app.use("/api/send", rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: 8,
  standardHeaders: "draft-7",
  legacyHeaders: false,
  message: { error: "Too many emails. Please wait and try again later." }
}));

const services = new Set(["Cash App", "Chime", "Apple Pay", "Zelle", "Venmo"]);
const clean = (s, max) => String(s || "").trim().slice(0, max);

app.post("/api/send", async (req, res) => {
  const recipient = clean(req.body.recipient, 254);
  const service = clean(req.body.service, 40);
  const subject = clean(req.body.subject, 150);
  const message = clean(req.body.message, 3000);
  const senderName = clean(req.body.senderName, 80) || "Payment Notice";

  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(recipient))
    return res.status(400).json({ error: "Enter a valid recipient email." });
  if (!services.has(service))
    return res.status(400).json({ error: "Choose a supported service." });
  if (!subject || !message)
    return res.status(400).json({ error: "Subject and message are required." });

  const required = ["SMTP_HOST", "SMTP_USER", "SMTP_PASS", "FROM_EMAIL"];
  if (required.some(k => !process.env[k]))
    return res.status(503).json({ error: "Email sending is not configured yet. Set SMTP settings in the server .env file." });

  try {
    const transporter = nodemailer.createTransport({
      host: process.env.SMTP_HOST,
      port: Number(process.env.SMTP_PORT || 587),
      secure: String(process.env.SMTP_SECURE).toLowerCase() === "true",
      auth: { user: process.env.SMTP_USER, pass: process.env.SMTP_PASS }
    });

    const appName = clean(process.env.APP_NAME, 80) || "Payment Notice";
    const fromName = clean(process.env.FROM_NAME, 80) || appName;
    const safeMessage = message.replace(/</g, "&lt;").replace(/>/g, "&gt;");
    await transporter.sendMail({
      from: { name: fromName, address: process.env.FROM_EMAIL },
      to: recipient,
      subject,
      text: `${message}\n\nThis is a message sent by ${appName}. It is not an official notification from ${service} and does not verify a payment.`,
      html: `<div style="font-family:Arial,sans-serif;max-width:600px;margin:auto;padding:24px;color:#172033"><div style="font-size:12px;letter-spacing:1px;color:#657083">PERSONAL PAYMENT NOTICE</div><h2>${escapeHtml(subject)}</h2><p>${safeMessage.replace(/\n/g, "<br>")}</p><hr style="border:0;border-top:1px solid #e5e7eb"><p style="font-size:12px;color:#657083">Sent using ${escapeHtml(appName)}. This is not an official message from ${escapeHtml(service)} and does not confirm that a payment was made or received.</p></div>`
    });
    res.json({ ok: true, message: "Email accepted by your mail server for delivery." });
  } catch (err) {
    console.error("Email send error:", err.message);
    res.status(502).json({ error: "The email could not be sent. Check SMTP settings and sender verification." });
  }
});

function escapeHtml(s) {
  return String(s).replace(/[&<>"']/g, c => ({ "&":"&amp;", "<":"&lt;", ">":"&gt;", '"':"&quot;", "'":"&#39;" }[c]));
}

const port = Number(process.env.PORT || 3000);
app.listen(port, () => console.log(`Payment Notice running on http://localhost:${port}`));
