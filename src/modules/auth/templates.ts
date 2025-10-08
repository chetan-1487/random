export const getOtpVerificationTemplate = (otp: string) => `
  <div style="font-family: Arial, sans-serif; line-height:1.6;">
    <h2>Your Verification Code</h2>
    <p>Use the code below to continue:</p>
    <div style="font-size: 24px; font-weight: bold; letter-spacing: 4px; padding: 12px 16px; border: 1px dashed #888; display:inline-block;">
      ${otp}
    </div>
    <p>This code expires in <strong>10 minutes</strong>.</p>
  </div>
`;
