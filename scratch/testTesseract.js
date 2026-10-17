const Tesseract = require('tesseract.js');
const path = require('path');

async function testOCR() {
  const imagePath = '/Users/ayush/.gemini/antigravity-ide/brain/b2b433cb-75d6-41d8-b4b1-77ec38ff52bc/.user_uploaded/media_1790859326763.png';
  console.log('Starting OCR on', imagePath);
  try {
    const { data: { text } } = await Tesseract.recognize(
      imagePath,
      'eng',
      { logger: m => console.log(m) }
    );
    console.log('--- EXTRACTED TEXT ---');
    console.log(text.substring(0, 1000));
  } catch (err) {
    console.error('OCR Error:', err);
  }
}
testOCR();
