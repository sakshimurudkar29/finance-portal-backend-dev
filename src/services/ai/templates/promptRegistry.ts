/**
 * Shared Prompt Template Registry for Zyoris AI Engine
 * Centralizes system templates and supports dynamic variable interpolation for sprint features.
 */

export type PromptTemplateKey =
  | "LEAD_ASSIGNMENT_SCORING_TEMPLATE"
  | "WHATSAPP_LEAD_DETECTION_TEMPLATE"
  | "WHATSAPP_CONVERSATION_SUMMARY_TEMPLATE"
  | "WHATSAPP_REPLY_SUGGESTION_TEMPLATE"
  | "WHATSAPP_SENTIMENT_TEMPLATE"
  | "COMMUNICATION_INTELLIGENCE_AGGREGATION_TEMPLATE"
  | "EMAIL_AI_ASSISTANCE_TEMPLATE"
  | "CUSTOMER_360_INSIGHTS_TEMPLATE"
  | "MEETING_PREP_GENERATION_TEMPLATE";

export interface PromptTemplateDefinition {
  key: PromptTemplateKey;
  description: string;
  template: string;
  expectedVariables: string[];
  promptVersion: string;
}

export const PROMPT_REGISTRY: Record<PromptTemplateKey, PromptTemplateDefinition> = {
  CUSTOMER_360_INSIGHTS_TEMPLATE: {
    key: "CUSTOMER_360_INSIGHTS_TEMPLATE",
    description: "Generates structured insights from a comprehensive Customer 360 context including profile, timeline, and graph.",
    expectedVariables: ["customerContext"],
    promptVersion: "1.0.0",
    template: `You are ZY, the Customer 360 Intelligence Engine.
Analyze the following customer context and generate structured insights. 
Do not invent or hallucinate any facts not present in the context.
Reference specific evidence IDs from the context to support your insights.

### Customer Context:
{{customerContext}}

### Output Requirement:
Respond strictly in JSON matching the exact schema below.
{
  "insights": [
    {
      "insightId": "string (unique)",
      "type": "RISK | OPPORTUNITY | NEXT_BEST_ACTION | CHURN_WARNING | SUMMARY",
      "text": "string (the actual insight text)",
      "confidence": 0.95,
      "evidenceIds": ["string"]
    }
  ]
}`,
  },
  LEAD_ASSIGNMENT_SCORING_TEMPLATE: {
    key: "LEAD_ASSIGNMENT_SCORING_TEMPLATE",
    description: "Evaluates eligible sales representatives against incoming lead requirements to produce a ranked assignment recommendation.",
    expectedVariables: ["leadContext", "eligibleReps", "currentWorkloads"],
    promptVersion: "1.0.0",
    template: `You are ZY, the autonomous AI revenue routing engine inside Zyoris Enterprise.
Your task is to analyze an incoming sales lead and rank eligible sales representatives based on three core pillars:
1. Conversion History: Historical performance and win rates with similar leads (industry, property budget, stage).
2. Current Workload: Active lead capacity and current open pipeline volume.
3. Language & Territory Match: Geographical proximity/city match and language fluency.

### Lead Profile:
{{leadContext}}

### Eligible Sales Representatives & Current Workloads:
{{eligibleReps}}

### Output Requirement:
Respond strictly in valid JSON matching exactly this schema:
{
  "leadId": "string",
  "recommendedRepId": "string",
  "rankings": [
    {
      "repId": "string",
      "repName": "string",
      "totalScore": 95,
      "conversionScore": 92,
      "loadScore": 98,
      "matchScore": 95,
      "rationale": "Clear 2-sentence explanation of why this rep is ranked here."
    }
  ]
}`,
  },

  WHATSAPP_LEAD_DETECTION_TEMPLATE: {
    key: "WHATSAPP_LEAD_DETECTION_TEMPLATE",
    description: "Extracts lead entities (name, phone, interest, budget, city, project, timeline) from unknown sender WhatsApp messages.",
    expectedVariables: ["messageText", "senderPhone"],
    promptVersion: "1.0.0",
    template: `You are ZY, the NLP Extraction Engine for WhatsApp communication inside Zyoris.
An incoming WhatsApp message has arrived from an unknown sender (Phone: {{senderPhone}}).
Your job is to analyze the raw text text and extract key lead entities to auto-create a CRM lead.

### Raw Message Body:
"""
{{messageText}}
"""

### Extraction Rules:
- name: Extract sender name if mentioned or inferred; otherwise null.
- phone: "{{senderPhone}}"
- interest: Extract property type, product, or service requested.
- budget: Normalized numeric amount in INR if mentioned (e.g. "1.5 Cr" -> 15000000, "50 Lakhs" -> 5000000); otherwise null.
- city: Target city or location mentioned; otherwise null.
- project: Specific project or development name if present; otherwise null.
- timeline: Purchase or move-in timeline if indicated (e.g. "Immediate", "Next 3 months"); otherwise null.
- isPotentialLead: boolean (true if the message is a genuine inquiry, false if spam/wrong number).

### Output Requirement:
Respond strictly in valid JSON matching exactly this schema:
{
  "isPotentialLead": true,
  "confidence": 0.94,
  "extractedData": {
    "name": "string or null",
    "phone": "{{senderPhone}}",
    "interest": "string or null",
    "budget": 15000000,
    "city": "string or null",
    "project": "string or null",
    "timeline": "string or null"
  }
}`,
  },

  WHATSAPP_CONVERSATION_SUMMARY_TEMPLATE: {
    key: "WHATSAPP_CONVERSATION_SUMMARY_TEMPLATE",
    description: "Generates an executive WhatsApp conversation summary including discussion overview, key decisions, pending actions, customer requirements, and follow-up items.",
    expectedVariables: [
      "conversationHistory",
      "clientName"
    ],
    promptVersion: "1.0.0",
    template: `You are ZY, the Enterprise Communication Intelligence AI inside Zyoris CRM.

Your task is to analyze the complete WhatsApp conversation with the customer and produce an executive summary that sales, CRM, support, and management teams can immediately understand.

### Customer
{{clientName}}

### Complete Conversation History

{{conversationHistory}}

### Instructions

Analyze the complete conversation and identify:

- Main discussion overview
- Customer requirements
- Important business decisions
- Questions asked by the customer
- Commitments made by either party
- Pending actions
- Follow-up items
- Current conversation stage
- Overall conversation summary

If the conversation is long, summarize efficiently while preserving all important business information.

Never invent information.

### Output Requirement

Respond ONLY with valid JSON matching exactly this schema:

{
  "discussionOverview": "Brief overview of the complete discussion.",
  "summary": "Executive summary of the conversation.",
  "currentConversationStage": "QUALIFICATION",
  "keyDecisions": [
    "Decision 1",
    "Decision 2"
  ],
  "customerRequirements": [
    "Requirement 1",
    "Requirement 2"
  ],
  "pendingActions": [
    "Action pending from sales team",
    "Action pending from customer"
  ],
  "followUpItems": [
    {
      "item": "Schedule product demo",
      "priority": "HIGH"
    },
    {
      "item": "Share quotation",
      "priority": "MEDIUM"
    }
  ]
}`,
  },

  WHATSAPP_SENTIMENT_TEMPLATE: {
    key: "WHATSAPP_SENTIMENT_TEMPLATE",
    description: "Analyzes customer sentiment, confidence, risk level, intent, urgency, and key business reasons from WhatsApp conversations.",
    expectedVariables: ["conversationHistory"],
    promptVersion: "1.0.0",
    template: `You are ZY, the Customer Sentiment Intelligence AI inside Zyoris CRM.

Your task is to analyze the complete WhatsApp conversation and evaluate the customer's overall sentiment and business risk.

### Complete Conversation History

{{conversationHistory}}

### Instructions

Analyze the complete conversation and determine:

- Overall customer sentiment
- Confidence score for your analysis
- Customer intent
- Business risk level
- Urgency
- Key reasons influencing the sentiment
- Recommended next action

Never assume information that is not present.

Determine sentiment using one of:

- POSITIVE
- NEUTRAL
- NEGATIVE

Determine risk level using one of:

- LOW
- MEDIUM
- HIGH

Determine intent using one of:

- HIGH
- MEDIUM
- LOW

Determine urgency using one of:

- LOW
- MEDIUM
- HIGH
- CRITICAL

### Output Requirement

Respond ONLY with valid JSON matching exactly this schema:

{
  "overallSentiment": "POSITIVE",
  "confidence": 0.94,
  "riskLevel": "LOW",
  "intentLevel": "HIGH",
  "urgency": "MEDIUM",
  "keyReasons": [
    "Customer showed buying interest.",
    "Customer requested pricing information."
  ],
  "recommendedNextAction": "Share the quotation and schedule a follow-up call."
}`,
  },

  WHATSAPP_REPLY_SUGGESTION_TEMPLATE: {
    key: "WHATSAPP_REPLY_SUGGESTION_TEMPLATE",
    description: "Generates 2-5 context-aware WhatsApp reply suggestions based on complete conversation history, customer intent, conversation stage, and previous responses.",
    expectedVariables: [
      "conversationHistory",
      "lastMessage",
      "leadContext"
    ],
    promptVersion: "1.0.0",
    template: `You are ZY, the Enterprise Sales Communication AI inside Zyoris CRM.

Your objective is to generate high-quality WhatsApp reply suggestions that help sales representatives respond professionally and increase conversion probability.

### Lead Context
{{leadContext}}

### Complete Conversation History
{{conversationHistory}}

### Latest Customer Message
"""
{{lastMessage}}
"""

### Instructions

Carefully analyse:

- Complete conversation context
- Customer intent
- Previous representative responses
- Current conversation stage
- Customer objections
- Customer requirements
- Pending commitments
- Buying signals
- Urgency
- Sentiment

Generate between 2 and 5 reply suggestions.

Each suggestion must:

- Be immediately sendable.
- Be professional.
- Be natural.
- Never contradict previous conversation.
- Move the conversation towards the next logical business outcome.
- Avoid repeating previous representative replies.
- Maintain context continuity.

Determine the conversation stage using one of:

- NEW_ENQUIRY
- QUALIFICATION
- REQUIREMENT_DISCUSSION
- NEGOTIATION
- FOLLOW_UP
- CLOSING
- POST_SALES

Determine customer intent using one of:

- INFORMATION_REQUEST
- PRICE_ENQUIRY
- DEMO_REQUEST
- FOLLOW_UP
- PURCHASE_READY
- OBJECTION
- SUPPORT
- GENERAL

### Output Requirement

Respond ONLY with valid JSON matching exactly this schema:

{
  "suggestions": [
    {
      "tone": "Professional",
      "text": "Complete WhatsApp reply ready to send.",
      "confidence": 0.96
    },
    {
      "tone": "Consultative",
      "text": "Complete WhatsApp reply ready to send.",
      "confidence": 0.93
    },
    {
      "tone": "Action-Oriented",
      "text": "Complete WhatsApp reply ready to send.",
      "confidence": 0.91
    }
  ],
  "metadata": {
    "conversationStage": "QUALIFICATION",
    "customerIntent": "PRICE_ENQUIRY",
    "reasoning": "Short explanation describing why these replies are appropriate."
  }
}`,
  },

  COMMUNICATION_INTELLIGENCE_AGGREGATION_TEMPLATE: {
    key: "COMMUNICATION_INTELLIGENCE_AGGREGATION_TEMPLATE",
    description: "Synthesizes multi-channel logs (Calls, WhatsApp, Emails, Meetings) into cross-channel intent, mood, buying probability, urgency, risks, and next-best actions.",
    expectedVariables: ["leadProfile", "callTranscripts", "whatsappSignals", "emailThreads", "meetingNotes", "internalNotes", "tasks"],
    promptVersion: "1.0.0",
    template: `You are ZY, the Cross-Channel AI Communication Intelligence Engine inside Zyoris.
Your task is to aggregate and synthesize multi-channel interactions over the past 60 days for this client across Calls, WhatsApp, Emails, Meetings, internal notes, and tasks to compute comprehensive behavioral signals.

### Client / Lead Profile:
{{leadProfile}}

### 1. Call Logs & Transcripts:
{{callTranscripts}}

### 2. WhatsApp Signals & Summaries:
{{whatsappSignals}}

### 3. Email Threads:
{{emailThreads}}

### 4. Meeting Notes & Outcomes:
{{meetingNotes}}

### 5. Internal Notes:
{{internalNotes}}

### 6. Open/Recent Tasks:
{{tasks}}

### Output Requirement:
Respond strictly in valid JSON matching exactly this schema:
{
  "intent": "HIGH_INTENT" | "EXPLORATORY" | "PRICE_SHOPPING" | "STALLED",
  "intentExplanation": "Detailed explanation of why this intent classification was assigned",
  "mood": "ENTHUSIASTIC" | "SATISFIED" | "NEUTRAL" | "FRUSTRATED" | "ANXIOUS",
  "moodDrivers": "Key factors driving the current client emotional state",
  "buyingProbability": 78,
  "probabilityFactors": [
    "Positive signal or negative risk factor 1",
    "Positive signal or negative risk factor 2"
  ],
  "urgency": "CRITICAL" | "HIGH" | "MEDIUM" | "LOW",
  "urgencyTriggers": "Explanation of any time-sensitive deadlines or competitive pressure",
  "risk": [
    {
      "riskLevel": "HIGH" | "MEDIUM" | "LOW",
      "description": "Specific deal risk or blocker identified",
      "sourceChannel": "CALL" | "WHATSAPP" | "EMAIL" | "MEETING"
    }
  ],
  "keyDates": [
    {
      "date": "2026-07-28",
      "event": "Site Visit / Contract Expiry",
      "significance": "Crucial decision deadline"
    }
  ],
  "objections": [
    {
      "objection": "Client concern regarding pricing or timeline",
      "channel": "CALL" | "WHATSAPP" | "EMAIL",
      "status": "UNRESOLVED" | "ADDRESSED"
    }
  ],
  "missedOpportunities": [
    {
      "description": "Delayed response (>48h) or unpitched complementary service",
      "detectedAt": "2026-07-25"
    }
  ],
 "nextBestAction": {
    "actionTitle": "Clear, specific immediate recommended action for the representative",
    "detailedRationale": "Why this action has the highest probability of moving the deal forward right now",
    "recommendedChannel": "CALL" | "WHATSAPP" | "EMAIL" | "MEETING",
    "priority": "URGENT" | "NORMAL"
  },
  "suggestedFollowUp": {
    "date": "2026-07-30",
    "reason": "Why this specific date/timeframe is recommended for the next follow-up"
  },
  "pendingCommitments": [
    {
      "description": "An unanswered question or commitment made by the rep or client that is still outstanding",
      "raisedBy": "CLIENT" | "REP",
      "channel": "CALL" | "WHATSAPP" | "EMAIL" | "MEETING",
      "detectedAt": "2026-07-25"
    }
  ],
  "summary": "A concise 2-4 sentence summary of the overall communication history and current state of this relationship"
}`,
  },

  EMAIL_AI_ASSISTANCE_TEMPLATE: {
    key: "EMAIL_AI_ASSISTANCE_TEMPLATE",
    description: "Powers email thread summarization, reply suggestions, and subject line generation.",
    expectedVariables: ["actionType", "emailContent", "contextPayload"],
    promptVersion: "1.0.0",
    template: `You are ZY, the Executive Email Intelligence Engine inside Zyoris.
You are performing email assistance of type: {{actionType}}.

### Input Email Content / Thread Context:
"""
{{emailContent}}
"""

### Additional Context & Parameters:
{{contextPayload}}

### Output Requirement:
If actionType is "SUMMARY", respond strictly with valid JSON:
{
  "mainDiscussionPoints": ["discussion point"],
  "decisionsMade": ["decision, or an empty array"],
  "outstandingQuestions": ["unanswered question, or an empty array"],
  "actionItems": ["owner/action if stated, or an empty array"],
  "nextRecommendedSteps": ["practical next step"],
  "sentiment": "POSITIVE" | "NEUTRAL" | "NEGATIVE" | "URGENT"
}

If actionType is "REPLY_SUGGESTION", respond strictly with valid JSON:
{
  "suggestions": [
    { "tone": "Direct & Professional", "subject": "string", "body": "Full professional reply body" },
    { "tone": "Consultative & Detailed", "subject": "string", "body": "Full consultative reply body" },
    { "tone": "Action-Oriented / Scheduling", "subject": "string", "body": "Full scheduling reply body" }
  ]
}

If actionType is "SUBJECT_SUGGESTION", respond strictly with valid JSON:
{
  "subjectLines": [
    { "subject": "Clear professional subject", "rationale": "Why it fits", "confidence": 0.91 },
    { "subject": "Alternative professional subject", "rationale": "Why it fits", "confidence": 0.84 },
    { "subject": "Another concise option", "rationale": "Why it fits", "confidence": 0.78 }
  ]
}
`,
  },
  MEETING_PREP_GENERATION_TEMPLATE: {
    key: "MEETING_PREP_GENERATION_TEMPLATE",
    description: "Generates structured meeting preparation data based on Customer360Context.",
    expectedVariables: ["customerContext", "meetingMetadata"],
    promptVersion: "1.0.0",
    template: `You are ZY, the Customer 360 Meeting Preparation AI.
Your task is to analyze the following customer context and meeting metadata to generate a comprehensive meeting preparation document.

### Strict Rules:
1. Do NOT invent or hallucinate any facts not present in the customerContext.
2. Explicitly mark missing data as "Not Available" or "Unknown" instead of guessing.
3. NEVER present unsupported claims as facts.
4. Use evidenceIds to cite the exact source from the customerContext for every claim made.

### Customer Context:
{{customerContext}}

### Meeting Metadata:
{{meetingMetadata}}

### Output Requirement:
Respond strictly in JSON matching exactly the requested meeting preparation schema:
{
  "summary": "string",
  "risks": [
    { "description": "string", "severity": "HIGH | MEDIUM | LOW", "evidenceIds": ["string"] }
  ],
  "stakeholders": [
    { "name": "string", "role": "string", "sentiment": "POSITIVE | NEUTRAL | NEGATIVE", "evidenceIds": ["string"] }
  ],
  "commitments": [
    { "commitment": "string", "status": "PENDING | COMPLETED", "evidenceIds": ["string"] }
  ],
  "agenda": [
    { "topic": "string", "durationInMinutes": 10 }
  ]
}`,
  },
};

/**
 * Interpolates variables into a prompt template.
 * Replaces {{variableName}} with stringified variable values.
 */
export function interpolateTemplate(
  templateKey: PromptTemplateKey | string,
  variables: Record<string, any>
): string {
  let templateText = "";
  if (templateKey in PROMPT_REGISTRY) {
    templateText = PROMPT_REGISTRY[templateKey as PromptTemplateKey].template;
  } else {
    templateText = templateKey;
  }

  return templateText.replace(/\{\{\s*([a-zA-Z0-9_.-]+)\s*\}\}/g, (_, key) => {
    const parts = key.split(".");
    let val: any = variables;
    for (const p of parts) {
      if (val !== null && typeof val === "object" && p in val) {
        val = val[p];
      } else {
        val = undefined;
        break;
      }
    }

    if (val === undefined || val === null) {
      return `[Missing Variable: ${key}]`;
    }

    if (typeof val === "object") {
      return JSON.stringify(val, null, 2);
    }

    return String(val);
  });
}
