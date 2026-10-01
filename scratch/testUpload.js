const fs = require('fs');
const path = require('path');

async function run() {
  const FormData = require('form-data');
  const fetch = (await import('node-fetch')).default;
  
  const pdfPath = '/Users/ayush/Desktop/Projects/Zyoris/test-leads.pdf';
  const fileStream = fs.createReadStream(pdfPath);
  
  const formData = new FormData();
  formData.append('file', fileStream);
  
  // Need to auth. Let's look at the JWT in the logs.
  const token = "eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJ1c2VySWQiOiJjbW02MjB2d2kwMDAwa2hrc2pjOGlvdHE5Iiwicm9sZSI6IkFETUlOIiwib3JnYW5pemF0aW9uSWQiOiJjbXRiYXJxZG8wMDAwaXZwMjl0N2tsamhvIiwidG9rZW5UeXBlIjoiYWNjZXNzIiwiaWF0IjoxNzkwODU3Mjk1LCJleHAiOjE3OTA4NjQ0OTV9.dxKhars8p5bYKnAF9K7_TQNftFhzmp1I0MtPLmbB3F8";
  
  console.log("Uploading file...");
  const res = await fetch("http://localhost:4000/api/leads/import", {
    method: "POST",
    headers: {
      "Authorization": `Bearer ${token}`
    },
    body: formData
  });
  
  console.log("Status:", res.status);
  const data = await res.json();
  console.log("Response:", data);
  
  if (data.jobId) {
    console.log("Polling job:", data.jobId);
    let done = false;
    while (!done) {
      await new Promise(r => setTimeout(r, 2000));
      const pollRes = await fetch(`http://localhost:4000/api/leads/import/${data.jobId}`, {
        headers: { "Authorization": `Bearer ${token}` }
      });
      const pollData = await pollRes.json();
      console.log("Poll data:", pollData);
      if (pollData.status === "COMPLETED" || pollData.status === "FAILED") {
        done = true;
      }
    }
  }
}

run();
