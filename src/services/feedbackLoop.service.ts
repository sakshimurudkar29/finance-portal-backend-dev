export const feedbackLoopService = {
  async saveFeedback(leadId: string, feedback: any) {
    return { status: "success", savedAt: new Date() };
  }
};
