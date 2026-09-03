import { IntegrationProvider } from "../types/integration";
import { IntegrationSchemaEntityDTO } from "./connector.types";

/**
 * Static canonical schema definitions for supported integration providers.
 * Provides entity and field definitions for schema discovery and field mappings.
 */
export const PROVIDER_SCHEMAS: Record<string, IntegrationSchemaEntityDTO[]> = {
  [IntegrationProvider.HUBSPOT]: [
    {
      name: "Contact",
      label: "Contacts",
      fields: [
        { name: "contact_id", label: "Contact ID", dataType: "string", isRequired: true, isReadOnly: true, isCustom: false },
        { name: "email", label: "Email Address", dataType: "string", isRequired: true, isReadOnly: false, isCustom: false },
        { name: "firstname", label: "First Name", dataType: "string", isRequired: false, isReadOnly: false, isCustom: false },
        { name: "lastname", label: "Last Name", dataType: "string", isRequired: false, isReadOnly: false, isCustom: false },
        { name: "phone", label: "Phone Number", dataType: "string", isRequired: false, isReadOnly: false, isCustom: false },
        { name: "company", label: "Company Name", dataType: "string", isRequired: false, isReadOnly: false, isCustom: false },
        { name: "lifecyclestage", label: "Lifecycle Stage", dataType: "lookup", isRequired: false, isReadOnly: false, isCustom: false },
        { name: "createdate", label: "Created Date", dataType: "date", isRequired: false, isReadOnly: true, isCustom: false },
      ],
    },
    {
      name: "Deal",
      label: "Deals",
      fields: [
        { name: "deal_id", label: "Deal ID", dataType: "string", isRequired: true, isReadOnly: true, isCustom: false },
        { name: "dealname", label: "Deal Name", dataType: "string", isRequired: true, isReadOnly: false, isCustom: false },
        { name: "amount", label: "Amount", dataType: "number", isRequired: false, isReadOnly: false, isCustom: false },
        { name: "dealstage", label: "Deal Stage", dataType: "lookup", isRequired: true, isReadOnly: false, isCustom: false },
        { name: "pipeline", label: "Pipeline", dataType: "lookup", isRequired: false, isReadOnly: false, isCustom: false },
        { name: "closedate", label: "Close Date", dataType: "date", isRequired: false, isReadOnly: false, isCustom: false },
      ],
    },
    {
      name: "Company",
      label: "Companies",
      fields: [
        { name: "company_id", label: "Company ID", dataType: "string", isRequired: true, isReadOnly: true, isCustom: false },
        { name: "company_name", label: "Company Name", dataType: "string", isRequired: true, isReadOnly: false, isCustom: false },
        { name: "domain", label: "Company Domain", dataType: "string", isRequired: false, isReadOnly: false, isCustom: false },
        { name: "industry", label: "Industry", dataType: "lookup", isRequired: false, isReadOnly: false, isCustom: false },
        { name: "city", label: "City", dataType: "string", isRequired: false, isReadOnly: false, isCustom: false },
      ],
    },
  ],

  [IntegrationProvider.SALESFORCE]: [
    {
      name: "Lead",
      label: "Leads",
      fields: [
        { name: "id", label: "Lead ID", dataType: "string", isRequired: true, isReadOnly: true, isCustom: false },
        { name: "FirstName", label: "First Name", dataType: "string", isRequired: false, isReadOnly: false, isCustom: false },
        { name: "LastName", label: "Last Name", dataType: "string", isRequired: true, isReadOnly: false, isCustom: false },
        { name: "Company", label: "Company", dataType: "string", isRequired: true, isReadOnly: false, isCustom: false },
        { name: "Email", label: "Email Address", dataType: "string", isRequired: false, isReadOnly: false, isCustom: false },
        { name: "Phone", label: "Phone", dataType: "string", isRequired: false, isReadOnly: false, isCustom: false },
        { name: "Status", label: "Lead Status", dataType: "lookup", isRequired: true, isReadOnly: false, isCustom: false },
        { name: "CreatedDate", label: "Created Date", dataType: "date", isRequired: false, isReadOnly: true, isCustom: false },
      ],
    },
    {
      name: "Contact",
      label: "Contacts",
      fields: [
        { name: "id", label: "Contact ID", dataType: "string", isRequired: true, isReadOnly: true, isCustom: false },
        { name: "FirstName", label: "First Name", dataType: "string", isRequired: false, isReadOnly: false, isCustom: false },
        { name: "LastName", label: "Last Name", dataType: "string", isRequired: true, isReadOnly: false, isCustom: false },
        { name: "Email", label: "Email Address", dataType: "string", isRequired: false, isReadOnly: false, isCustom: false },
        { name: "AccountId", label: "Account Reference", dataType: "lookup", isRequired: false, isReadOnly: false, isCustom: false },
      ],
    },
    {
      name: "Opportunity",
      label: "Opportunities",
      fields: [
        { name: "id", label: "Opportunity ID", dataType: "string", isRequired: true, isReadOnly: true, isCustom: false },
        { name: "Name", label: "Opportunity Name", dataType: "string", isRequired: true, isReadOnly: false, isCustom: false },
        { name: "Amount", label: "Amount", dataType: "number", isRequired: false, isReadOnly: false, isCustom: false },
        { name: "StageName", label: "Stage", dataType: "lookup", isRequired: true, isReadOnly: false, isCustom: false },
        { name: "CloseDate", label: "Close Date", dataType: "date", isRequired: true, isReadOnly: false, isCustom: false },
      ],
    },
  ],

  [IntegrationProvider.ZOHO]: [
    {
      name: "Lead",
      label: "Leads",
      fields: [
        { name: "id", label: "Record ID", dataType: "string", isRequired: true, isReadOnly: true, isCustom: false },
        { name: "First_Name", label: "First Name", dataType: "string", isRequired: false, isReadOnly: false, isCustom: false },
        { name: "Last_Name", label: "Last Name", dataType: "string", isRequired: true, isReadOnly: false, isCustom: false },
        { name: "Email", label: "Email", dataType: "string", isRequired: false, isReadOnly: false, isCustom: false },
        { name: "Company", label: "Company", dataType: "string", isRequired: true, isReadOnly: false, isCustom: false },
        { name: "Lead_Status", label: "Lead Status", dataType: "lookup", isRequired: false, isReadOnly: false, isCustom: false },
      ],
    },
    {
      name: "Deal",
      label: "Deals",
      fields: [
        { name: "id", label: "Deal ID", dataType: "string", isRequired: true, isReadOnly: true, isCustom: false },
        { name: "Deal_Name", label: "Deal Name", dataType: "string", isRequired: true, isReadOnly: false, isCustom: false },
        { name: "Amount", label: "Amount", dataType: "number", isRequired: false, isReadOnly: false, isCustom: false },
        { name: "Stage", label: "Stage", dataType: "lookup", isRequired: true, isReadOnly: false, isCustom: false },
        { name: "Closing_Date", label: "Closing Date", dataType: "date", isRequired: false, isReadOnly: false, isCustom: false },
      ],
    },
  ],

  [IntegrationProvider.STRIPE]: [
    {
      name: "Customer",
      label: "Customers",
      fields: [
        { name: "id", label: "Customer ID", dataType: "string", isRequired: true, isReadOnly: true, isCustom: false },
        { name: "email", label: "Customer Email", dataType: "string", isRequired: true, isReadOnly: false, isCustom: false },
        { name: "name", label: "Full Name", dataType: "string", isRequired: false, isReadOnly: false, isCustom: false },
        { name: "phone", label: "Phone Number", dataType: "string", isRequired: false, isReadOnly: false, isCustom: false },
        { name: "currency", label: "Currency", dataType: "string", isRequired: false, isReadOnly: false, isCustom: false },
        { name: "balance", label: "Account Balance", dataType: "number", isRequired: false, isReadOnly: true, isCustom: false },
        { name: "created", label: "Created Timestamp", dataType: "date", isRequired: false, isReadOnly: true, isCustom: false },
      ],
    },
    {
      name: "Charge",
      label: "Charges",
      fields: [
        { name: "id", label: "Charge ID", dataType: "string", isRequired: true, isReadOnly: true, isCustom: false },
        { name: "amount", label: "Amount", dataType: "number", isRequired: true, isReadOnly: true, isCustom: false },
        { name: "currency", label: "Currency", dataType: "string", isRequired: true, isReadOnly: true, isCustom: false },
        { name: "status", label: "Payment Status", dataType: "string", isRequired: true, isReadOnly: true, isCustom: false },
        { name: "customer", label: "Customer ID", dataType: "lookup", isRequired: false, isReadOnly: true, isCustom: false },
        { name: "paid", label: "Is Paid", dataType: "boolean", isRequired: true, isReadOnly: true, isCustom: false },
      ],
    },
    {
      name: "Invoice",
      label: "Invoices",
      fields: [
        { name: "id", label: "Invoice ID", dataType: "string", isRequired: true, isReadOnly: true, isCustom: false },
        { name: "customer", label: "Customer ID", dataType: "lookup", isRequired: true, isReadOnly: false, isCustom: false },
        { name: "amount_due", label: "Amount Due", dataType: "number", isRequired: true, isReadOnly: true, isCustom: false },
        { name: "status", label: "Invoice Status", dataType: "lookup", isRequired: true, isReadOnly: false, isCustom: false },
        { name: "due_date", label: "Due Date", dataType: "date", isRequired: false, isReadOnly: false, isCustom: false },
      ],
    },
  ],

  [IntegrationProvider.RAZORPAY]: [
    {
      name: "Payment",
      label: "Payments",
      fields: [
        { name: "id", label: "Payment ID", dataType: "string", isRequired: true, isReadOnly: true, isCustom: false },
        { name: "amount", label: "Amount (Paise)", dataType: "number", isRequired: true, isReadOnly: true, isCustom: false },
        { name: "currency", label: "Currency", dataType: "string", isRequired: true, isReadOnly: true, isCustom: false },
        { name: "status", label: "Payment Status", dataType: "string", isRequired: true, isReadOnly: true, isCustom: false },
        { name: "email", label: "Payer Email", dataType: "string", isRequired: false, isReadOnly: false, isCustom: false },
        { name: "contact", label: "Payer Contact", dataType: "string", isRequired: false, isReadOnly: false, isCustom: false },
        { name: "order_id", label: "Order ID", dataType: "lookup", isRequired: false, isReadOnly: true, isCustom: false },
      ],
    },
    {
      name: "Order",
      label: "Orders",
      fields: [
        { name: "id", label: "Order ID", dataType: "string", isRequired: true, isReadOnly: true, isCustom: false },
        { name: "amount", label: "Amount", dataType: "number", isRequired: true, isReadOnly: false, isCustom: false },
        { name: "currency", label: "Currency", dataType: "string", isRequired: true, isReadOnly: false, isCustom: false },
        { name: "receipt", label: "Receipt Number", dataType: "string", isRequired: false, isReadOnly: false, isCustom: false },
        { name: "status", label: "Order Status", dataType: "string", isRequired: true, isReadOnly: true, isCustom: false },
      ],
    },
  ],

  [IntegrationProvider.SHOPIFY]: [
    {
      name: "Customer",
      label: "Customers",
      fields: [
        { name: "id", label: "Customer ID", dataType: "string", isRequired: true, isReadOnly: true, isCustom: false },
        { name: "first_name", label: "First Name", dataType: "string", isRequired: false, isReadOnly: false, isCustom: false },
        { name: "last_name", label: "Last Name", dataType: "string", isRequired: false, isReadOnly: false, isCustom: false },
        { name: "email", label: "Email Address", dataType: "string", isRequired: true, isReadOnly: false, isCustom: false },
        { name: "phone", label: "Phone", dataType: "string", isRequired: false, isReadOnly: false, isCustom: false },
        { name: "orders_count", label: "Total Orders", dataType: "number", isRequired: false, isReadOnly: true, isCustom: false },
      ],
    },
    {
      name: "Order",
      label: "Orders",
      fields: [
        { name: "id", label: "Order ID", dataType: "string", isRequired: true, isReadOnly: true, isCustom: false },
        { name: "order_number", label: "Order Number", dataType: "string", isRequired: true, isReadOnly: true, isCustom: false },
        { name: "total_price", label: "Total Price", dataType: "number", isRequired: true, isReadOnly: true, isCustom: false },
        { name: "currency", label: "Currency", dataType: "string", isRequired: true, isReadOnly: true, isCustom: false },
        { name: "financial_status", label: "Financial Status", dataType: "lookup", isRequired: true, isReadOnly: false, isCustom: false },
        { name: "customer_id", label: "Customer ID", dataType: "lookup", isRequired: false, isReadOnly: true, isCustom: false },
      ],
    },
  ],

  [IntegrationProvider.GOOGLE_WORKSPACE]: [
    {
      name: "Message",
      label: "Gmail Messages",
      fields: [
        { name: "id", label: "Message ID", dataType: "string", isRequired: true, isReadOnly: true, isCustom: false },
        { name: "threadId", label: "Thread ID", dataType: "string", isRequired: true, isReadOnly: true, isCustom: false },
        { name: "snippet", label: "Snippet", dataType: "string", isRequired: false, isReadOnly: true, isCustom: false },
        { name: "internalDate", label: "Date Received", dataType: "date", isRequired: true, isReadOnly: true, isCustom: false },
      ],
    },
    {
      name: "CalendarEvent",
      label: "Calendar Events",
      fields: [
        { name: "id", label: "Event ID", dataType: "string", isRequired: true, isReadOnly: true, isCustom: false },
        { name: "summary", label: "Event Title", dataType: "string", isRequired: true, isReadOnly: false, isCustom: false },
        { name: "description", label: "Description", dataType: "string", isRequired: false, isReadOnly: false, isCustom: false },
        { name: "start", label: "Start Time", dataType: "date", isRequired: true, isReadOnly: false, isCustom: false },
        { name: "end", label: "End Time", dataType: "date", isRequired: true, isReadOnly: false, isCustom: false },
      ],
    },
  ],

  [IntegrationProvider.META_WHATSAPP]: [
    {
      name: "Message",
      label: "Messages",
      fields: [
        { name: "id", label: "Message ID", dataType: "string", isRequired: true, isReadOnly: true, isCustom: false },
        { name: "from", label: "Sender Number", dataType: "string", isRequired: true, isReadOnly: true, isCustom: false },
        { name: "to", label: "Recipient Number", dataType: "string", isRequired: true, isReadOnly: false, isCustom: false },
        { name: "type", label: "Message Type", dataType: "lookup", isRequired: true, isReadOnly: false, isCustom: false },
        { name: "timestamp", label: "Timestamp", dataType: "date", isRequired: true, isReadOnly: true, isCustom: false },
      ],
    },
  ],

  [IntegrationProvider.SLACK]: [
    {
      name: "Message",
      label: "Channel Messages",
      fields: [
        { name: "id", label: "Message TS", dataType: "string", isRequired: true, isReadOnly: true, isCustom: false },
        { name: "channel", label: "Channel ID", dataType: "string", isRequired: true, isReadOnly: false, isCustom: false },
        { name: "text", label: "Message Text", dataType: "string", isRequired: true, isReadOnly: false, isCustom: false },
        { name: "user", label: "User ID", dataType: "lookup", isRequired: false, isReadOnly: true, isCustom: false },
      ],
    },
    {
      name: "Channel",
      label: "Channels",
      fields: [
        { name: "id", label: "Channel ID", dataType: "string", isRequired: true, isReadOnly: true, isCustom: false },
        { name: "name", label: "Channel Name", dataType: "string", isRequired: true, isReadOnly: false, isCustom: false },
        { name: "is_private", label: "Is Private", dataType: "boolean", isRequired: true, isReadOnly: false, isCustom: false },
      ],
    },
  ],

  [IntegrationProvider.CUSTOM_WEBHOOK]: [
    {
      name: "WebhookEvent",
      label: "Inbound Events",
      fields: [
        { name: "id", label: "Event ID", dataType: "string", isRequired: true, isReadOnly: true, isCustom: false },
        { name: "event", label: "Event Name", dataType: "string", isRequired: true, isReadOnly: false, isCustom: false },
        { name: "payload", label: "Payload JSON", dataType: "string", isRequired: true, isReadOnly: false, isCustom: false },
        { name: "timestamp", label: "Received At", dataType: "date", isRequired: true, isReadOnly: true, isCustom: false },
      ],
    },
  ],

  [IntegrationProvider.CUSTOM_API]: [
    {
      name: "Record",
      label: "Custom API Records",
      fields: [
        { name: "id", label: "Record ID", dataType: "string", isRequired: true, isReadOnly: true, isCustom: false },
        { name: "name", label: "Record Name", dataType: "string", isRequired: false, isReadOnly: false, isCustom: false },
        { name: "payload", label: "Payload JSON", dataType: "string", isRequired: false, isReadOnly: false, isCustom: false },
        { name: "updatedAt", label: "Updated At", dataType: "date", isRequired: false, isReadOnly: true, isCustom: false },
      ],
    },
  ],
};

