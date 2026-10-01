const Groq = require("groq-sdk");
const fs = require("fs");

const groq = new Groq({
  apiKey: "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"
});

async function run() {
  try {
    const imagePath = "/Users/ayush/.gemini/antigravity-ide/brain/b2b433cb-75d6-41d8-b4b1-77ec38ff52bc/.user_uploaded/media_1790859343347.png";
    const imageBase64 = fs.readFileSync(imagePath, { encoding: 'base64' });

    console.log("Sending request to Groq Vision...");
    const response = await groq.chat.completions.create({
      model: "openai/gpt-oss-120b",
      messages: [
        {
          role: "user",
          content: [
            { type: "text", text: "Extract the text from this table." },
            { type: "image_url", image_url: { url: `data:image/png;base64,${imageBase64}` } }
          ]
        }
      ],
      max_tokens: 1024
    });

    console.log("RESPONSE:", response.choices[0].message.content);
  } catch (err) {
    console.error("ERROR:", err.message, err);
  }
}

run();
