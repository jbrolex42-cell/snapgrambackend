const RESEND_API_URL = "https://api.resend.com/emails";

function escapeHtml(value = "") {
  return String(value)
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#039;");
}

async function sendEmail({
  to,
  subject,
  text,
  html,
}) {
  const apiKey = process.env.RESEND_API_KEY;
  const from = process.env.EMAIL_FROM;

  if (!apiKey) {
    throw new Error("RESEND_API_KEY is not configured.");
  }

  if (!from) {
    throw new Error("EMAIL_FROM is not configured.");
  }

  if (!to) {
    throw new Error("Recipient email address is required.");
  }

  const response = await fetch(RESEND_API_URL, {
    method: "POST",

    headers: {
      Authorization: `Bearer ${apiKey}`,
      "Content-Type": "application/json",
    },

    body: JSON.stringify({
      from,
      to: [to],
      subject,
      text,
      html,
    }),
  });

  const result = await response.json().catch(() => ({}));

  if (!response.ok) {
    console.error("[EMAIL] RESEND DELIVERY FAILED:", {
      status: response.status,
      message: result?.message || "Email delivery failed.",
      name: result?.name,
    });

    throw new Error(
      result?.message || "Unable to send email. Please try again."
    );
  }

  console.log("[EMAIL] EMAIL ACCEPTED BY RESEND:", {
    emailId: result?.id || "unknown",
  });

  return result;
}

async function sendPasswordResetEmail({
  email,
  username,
  resetToken,
}) {
  if (!email) {
    throw new Error(
      "Password reset email address is required."
    );
  }

  if (!resetToken) {
    throw new Error(
      "Password reset token is required."
    );
  }

  const mobileAppUrl =
    process.env.MOBILE_APP_URL ||
    "mobile://reset-password";

  const separator = mobileAppUrl.includes("?")
    ? "&"
    : "?";

  const resetUrl =
    `${mobileAppUrl}${separator}token=${encodeURIComponent(resetToken)}`;

  const safeUsername = escapeHtml(username || "there");
  const safeResetUrl = escapeHtml(resetUrl);

  const text = `Hi ${username || "there"},

We received a request to reset your Snapgram password.

Open this link to choose a new password:

${resetUrl}

This link expires in 1 hour.

If you didn't request a password reset, you can safely ignore this email.

Snapgram`;

  const html = `
    <!DOCTYPE html>
    <html>
      <head>
        <meta charset="UTF-8" />
        <meta name="viewport" content="width=device-width, initial-scale=1.0" />
        <title>Reset your Snapgram password</title>
      </head>

      <body style="
        margin:0;
        padding:0;
        background:#fafafa;
        font-family:Arial,Helvetica,sans-serif;
        color:#262626;
      ">
        <div style="
          max-width:520px;
          margin:0 auto;
          padding:40px 20px;
        ">
          <div style="
            background:#ffffff;
            border:1px solid #dbdbdb;
            border-radius:12px;
            padding:32px 24px;
          ">
            <h1 style="
              text-align:center;
              font-size:32px;
              margin:0 0 32px;
              color:#262626;
            ">
              Snapgram
            </h1>

            <h2 style="font-size:22px;margin:0 0 20px;">
              Reset your password
            </h2>

            <p style="font-size:15px;line-height:1.6;">
              Hi ${safeUsername},
            </p>

            <p style="font-size:15px;line-height:1.6;">
              We received a request to reset your Snapgram password.
            </p>

            <div style="text-align:center;margin:30px 0;">
              <a
                href="${safeResetUrl}"
                style="
                  display:inline-block;
                  background:#0095F6;
                  color:#ffffff;
                  padding:13px 28px;
                  border-radius:8px;
                  text-decoration:none;
                  font-size:15px;
                  font-weight:bold;
                "
              >
                Reset password
              </a>
            </div>

            <p style="
              font-size:14px;
              line-height:1.6;
              color:#737373;
            ">
              This link expires in 1 hour.
            </p>

            <p style="
              font-size:14px;
              line-height:1.6;
              color:#737373;
            ">
              If you didn't request a password reset,
              you can safely ignore this email.
            </p>

            <div style="
              margin-top:32px;
              padding-top:20px;
              border-top:1px solid #efefef;
              text-align:center;
            ">
              <p style="font-size:13px;color:#8e8e8e;">
                — Snapgram
              </p>
            </div>
          </div>
        </div>
      </body>
    </html>
  `;

  return sendEmail({
    to: email,
    subject: "Reset your Snapgram password",
    text,
    html,
  });
}

async function sendTwoFactorCode({
  email,
  username,
  code,
}) {
  if (!email) {
    throw new Error(
      "Two-factor authentication email address is required."
    );
  }

  if (!code) {
    throw new Error(
      "Two-factor authentication code is required."
    );
  }

  const safeUsername = escapeHtml(username || "there");
  const safeCode = escapeHtml(code);

  const text = `Hi ${username || "there"},

Your Snapgram security code is:

${code}

This code expires in 10 minutes.

If you did not try to sign in to Snapgram, please change your password immediately.

Snapgram`;

  const html = `
    <!DOCTYPE html>
    <html>
      <head>
        <meta charset="UTF-8" />
        <meta name="viewport" content="width=device-width, initial-scale=1.0" />
        <title>Snapgram security code</title>
      </head>

      <body style="
        margin:0;
        padding:0;
        background:#fafafa;
        font-family:Arial,Helvetica,sans-serif;
        color:#262626;
      ">
        <div style="
          max-width:520px;
          margin:0 auto;
          padding:40px 20px;
        ">
          <div style="
            background:#ffffff;
            border:1px solid #dbdbdb;
            border-radius:12px;
            padding:32px 24px;
          ">
            <h1 style="
              text-align:center;
              font-size:32px;
              margin:0 0 30px;
            ">
              Snapgram
            </h1>

            <h2 style="font-size:22px;margin:0 0 18px;">
              Security code
            </h2>

            <p style="font-size:15px;line-height:1.6;">
              Hi ${safeUsername},
            </p>

            <p style="font-size:15px;line-height:1.6;">
              Use the following code to complete your Snapgram login:
            </p>

            <div style="margin:30px 0;text-align:center;">
              <div style="
                display:inline-block;
                padding:16px 28px;
                border:1px solid #dbdbdb;
                border-radius:10px;
                font-size:32px;
                font-weight:bold;
                letter-spacing:8px;
                color:#262626;
              ">
                ${safeCode}
              </div>
            </div>

            <p style="
              font-size:14px;
              line-height:1.6;
              color:#737373;
            ">
              This code expires in 10 minutes.
            </p>

            <p style="
              font-size:14px;
              line-height:1.6;
              color:#737373;
            ">
              If you did not try to sign in,
              change your password immediately.
            </p>

            <div style="
              margin-top:30px;
              padding-top:20px;
              border-top:1px solid #efefef;
              text-align:center;
            ">
              <span style="color:#8e8e8e;font-size:13px;">
                — Snapgram Security
              </span>
            </div>
          </div>
        </div>
      </body>
    </html>
  `;

  return sendEmail({
    to: email,
    subject: "Your Snapgram security code",
    text,
    html,
  });
}

module.exports = {
  sendPasswordResetEmail,
  sendTwoFactorCode,
};