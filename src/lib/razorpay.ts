import Razorpay from "razorpay";

export const razorpay = new Razorpay({
  key_id: process.env.KEY_ID || "rzp_test_placeholder",
  key_secret: process.env.KEY_SECRET || "rzp_secret_placeholder",
});