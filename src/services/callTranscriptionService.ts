// src/services/callTranscriptionService.ts
import axios from "axios";
import FormData from "form-data";
import { prisma } from "../lib/prisma";

export async function transcribeCall(callId: string): Promise<void> {
  const call = await prisma.call.findUnique({ where: { id: callId } });

  if (!call || !call.recordingUrl) {
    throw new Error("Call not found or has no recording URL");
  }

  await prisma.call.update({
    where: { id: callId },
    data: { transcriptionStatus: "PROCESSING" },
  });

  try {
    const audioResponse = await axios.get(call.recordingUrl, {
      responseType: "arraybuffer",
    });

    const form = new FormData();
    form.append("file", Buffer.from(audioResponse.data), {
      filename: `call-${callId}.${call.recordingFormat ?? "mp3"}`,
    });
    form.append("model", "whisper-large-v3-turbo");
    form.append("response_format", "text");

    const transcriptionResponse = await axios.post(
      "https://api.groq.com/openai/v1/audio/transcriptions",
      form,
      {
        headers: {
          ...form.getHeaders(),
          Authorization: `Bearer ${process.env.GROQ_API_KEY}`,
        },
        maxBodyLength: Infinity,
      }
    );

    const transcriptText =
      typeof transcriptionResponse.data === "string"
        ? transcriptionResponse.data
        : transcriptionResponse.data?.text ?? "";

    await prisma.call.update({
      where: { id: callId },
      data: {
        transcriptionStatus: "COMPLETED",
        transcriptText,
        transcriptionError: null,
      },
    });
  } catch (err: any) {
    await prisma.call.update({
      where: { id: callId },
      data: {
        transcriptionStatus: "FAILED",
        transcriptionError: err?.message ?? "Unknown transcription error",
      },
    });
    throw err;
  }
}