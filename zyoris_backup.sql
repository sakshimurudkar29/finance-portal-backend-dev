--
-- PostgreSQL database dump
--

\restrict Iq7COdndxcJGrp0BfhqxtgtVZJeitfscRDArPmYw2pPyys5nq84iHKwJA3noOfe

-- Dumped from database version 16.14 (Homebrew)
-- Dumped by pg_dump version 16.14 (Homebrew)

SET statement_timeout = 0;
SET lock_timeout = 0;
SET idle_in_transaction_session_timeout = 0;
SET client_encoding = 'UTF8';
SET standard_conforming_strings = on;
SELECT pg_catalog.set_config('search_path', '', false);
SET check_function_bodies = false;
SET xmloption = content;
SET client_min_messages = warning;
SET row_security = off;

--
-- Name: public; Type: SCHEMA; Schema: -; Owner: jaismacbook
--

-- *not* creating schema, since initdb creates it


ALTER SCHEMA public OWNER TO jaismacbook;

--
-- Name: SCHEMA public; Type: COMMENT; Schema: -; Owner: jaismacbook
--

COMMENT ON SCHEMA public IS '';


--
-- Name: ActivityEntityType; Type: TYPE; Schema: public; Owner: jaismacbook
--

CREATE TYPE public."ActivityEntityType" AS ENUM (
    'LEAD',
    'DEAL',
    'CONTACT'
);


ALTER TYPE public."ActivityEntityType" OWNER TO jaismacbook;

--
-- Name: CallOutcome; Type: TYPE; Schema: public; Owner: jaismacbook
--

CREATE TYPE public."CallOutcome" AS ENUM (
    'CONNECTED',
    'NO_ANSWER',
    'VOICEMAIL'
);


ALTER TYPE public."CallOutcome" OWNER TO jaismacbook;

--
-- Name: DealStage; Type: TYPE; Schema: public; Owner: jaismacbook
--

CREATE TYPE public."DealStage" AS ENUM (
    'NEW',
    'QUALIFIED',
    'PROPOSAL',
    'NEGOTIATION',
    'WON',
    'LOST'
);


ALTER TYPE public."DealStage" OWNER TO jaismacbook;

--
-- Name: EmailStatus; Type: TYPE; Schema: public; Owner: jaismacbook
--

CREATE TYPE public."EmailStatus" AS ENUM (
    'SENT',
    'FAILED'
);


ALTER TYPE public."EmailStatus" OWNER TO jaismacbook;

--
-- Name: FileDetectedType; Type: TYPE; Schema: public; Owner: jaismacbook
--

CREATE TYPE public."FileDetectedType" AS ENUM (
    'analytics',
    'leads',
    'mixed',
    'unknown'
);


ALTER TYPE public."FileDetectedType" OWNER TO jaismacbook;

--
-- Name: FileUploadStatus; Type: TYPE; Schema: public; Owner: jaismacbook
--

CREATE TYPE public."FileUploadStatus" AS ENUM (
    'PROCESSING',
    'DONE',
    'FAILED'
);


ALTER TYPE public."FileUploadStatus" OWNER TO jaismacbook;

--
-- Name: FinanceExpenseCategory; Type: TYPE; Schema: public; Owner: jaismacbook
--

CREATE TYPE public."FinanceExpenseCategory" AS ENUM (
    'TRAVEL',
    'OFFICE',
    'MARKETING',
    'SALARY',
    'OTHER'
);


ALTER TYPE public."FinanceExpenseCategory" OWNER TO jaismacbook;

--
-- Name: FinanceExpenseStatus; Type: TYPE; Schema: public; Owner: jaismacbook
--

CREATE TYPE public."FinanceExpenseStatus" AS ENUM (
    'PENDING',
    'APPROVED',
    'REIMBURSED'
);


ALTER TYPE public."FinanceExpenseStatus" OWNER TO jaismacbook;

--
-- Name: InvoiceStatus; Type: TYPE; Schema: public; Owner: jaismacbook
--

CREATE TYPE public."InvoiceStatus" AS ENUM (
    'DRAFT',
    'SENT',
    'PAID',
    'OVERDUE'
);


ALTER TYPE public."InvoiceStatus" OWNER TO jaismacbook;

--
-- Name: LeadActivityType; Type: TYPE; Schema: public; Owner: jaismacbook
--

CREATE TYPE public."LeadActivityType" AS ENUM (
    'CREATED',
    'STATUS_CHANGED',
    'NOTE_ADDED',
    'ASSIGNED',
    'UPDATED'
);


ALTER TYPE public."LeadActivityType" OWNER TO jaismacbook;

--
-- Name: LeadStatus; Type: TYPE; Schema: public; Owner: jaismacbook
--

CREATE TYPE public."LeadStatus" AS ENUM (
    'NEW',
    'CONTACTED',
    'QUALIFIED',
    'CLOSED'
);


ALTER TYPE public."LeadStatus" OWNER TO jaismacbook;

--
-- Name: LeaveStatus; Type: TYPE; Schema: public; Owner: jaismacbook
--

CREATE TYPE public."LeaveStatus" AS ENUM (
    'PENDING',
    'APPROVED',
    'REJECTED'
);


ALTER TYPE public."LeaveStatus" OWNER TO jaismacbook;

--
-- Name: LeaveType; Type: TYPE; Schema: public; Owner: jaismacbook
--

CREATE TYPE public."LeaveType" AS ENUM (
    'SICK',
    'CASUAL',
    'EARNED'
);


ALTER TYPE public."LeaveType" OWNER TO jaismacbook;

--
-- Name: TaskPriority; Type: TYPE; Schema: public; Owner: jaismacbook
--

CREATE TYPE public."TaskPriority" AS ENUM (
    'LOW',
    'MEDIUM',
    'HIGH'
);


ALTER TYPE public."TaskPriority" OWNER TO jaismacbook;

--
-- Name: TaskStatus; Type: TYPE; Schema: public; Owner: jaismacbook
--

CREATE TYPE public."TaskStatus" AS ENUM (
    'TODO',
    'IN_PROGRESS',
    'DONE'
);


ALTER TYPE public."TaskStatus" OWNER TO jaismacbook;

--
-- Name: WhatsAppDirection; Type: TYPE; Schema: public; Owner: jaismacbook
--

CREATE TYPE public."WhatsAppDirection" AS ENUM (
    'INBOUND',
    'OUTBOUND'
);


ALTER TYPE public."WhatsAppDirection" OWNER TO jaismacbook;

SET default_tablespace = '';

SET default_table_access_method = heap;

--
-- Name: Activity; Type: TABLE; Schema: public; Owner: jaismacbook
--

CREATE TABLE public."Activity" (
    id text NOT NULL,
    "organizationId" text NOT NULL,
    "entityType" public."ActivityEntityType" NOT NULL,
    "entityId" text NOT NULL,
    type text NOT NULL,
    message text NOT NULL,
    "createdById" text,
    metadata jsonb,
    "createdAt" timestamp(3) without time zone DEFAULT CURRENT_TIMESTAMP NOT NULL
);


ALTER TABLE public."Activity" OWNER TO jaismacbook;

--
-- Name: Attendance; Type: TABLE; Schema: public; Owner: jaismacbook
--

CREATE TABLE public."Attendance" (
    id text NOT NULL,
    "employeeId" text NOT NULL,
    "attendanceDate" timestamp(3) without time zone NOT NULL,
    "checkIn" timestamp(3) without time zone,
    "checkOut" timestamp(3) without time zone,
    "createdAt" timestamp(3) without time zone DEFAULT CURRENT_TIMESTAMP NOT NULL,
    "updatedAt" timestamp(3) without time zone NOT NULL
);


ALTER TABLE public."Attendance" OWNER TO jaismacbook;

--
-- Name: AuditLog; Type: TABLE; Schema: public; Owner: jaismacbook
--

CREATE TABLE public."AuditLog" (
    id text NOT NULL,
    "userId" text,
    action text NOT NULL,
    metadata jsonb,
    "createdAt" timestamp(3) without time zone DEFAULT CURRENT_TIMESTAMP NOT NULL,
    "organizationId" text
);


ALTER TABLE public."AuditLog" OWNER TO jaismacbook;

--
-- Name: Call; Type: TABLE; Schema: public; Owner: jaismacbook
--

CREATE TABLE public."Call" (
    id text NOT NULL,
    "organizationId" text NOT NULL,
    "contactId" text NOT NULL,
    duration integer NOT NULL,
    outcome public."CallOutcome" NOT NULL,
    notes text,
    "createdAt" timestamp(3) without time zone DEFAULT CURRENT_TIMESTAMP NOT NULL
);


ALTER TABLE public."Call" OWNER TO jaismacbook;

--
-- Name: ChatMessage; Type: TABLE; Schema: public; Owner: jaismacbook
--

CREATE TABLE public."ChatMessage" (
    id text NOT NULL,
    "sessionId" text NOT NULL,
    role text NOT NULL,
    content text NOT NULL,
    provider text,
    model text,
    "createdAt" timestamp(3) without time zone DEFAULT CURRENT_TIMESTAMP NOT NULL
);


ALTER TABLE public."ChatMessage" OWNER TO jaismacbook;

--
-- Name: ChatSession; Type: TABLE; Schema: public; Owner: jaismacbook
--

CREATE TABLE public."ChatSession" (
    id text NOT NULL,
    "userId" text NOT NULL,
    title text,
    "createdAt" timestamp(3) without time zone DEFAULT CURRENT_TIMESTAMP NOT NULL,
    "updatedAt" timestamp(3) without time zone NOT NULL,
    "organizationId" text
);


ALTER TABLE public."ChatSession" OWNER TO jaismacbook;

--
-- Name: Company; Type: TABLE; Schema: public; Owner: jaismacbook
--

CREATE TABLE public."Company" (
    id text NOT NULL,
    name text NOT NULL,
    industry text,
    website text,
    "organizationId" text NOT NULL,
    "createdAt" timestamp(3) without time zone DEFAULT CURRENT_TIMESTAMP NOT NULL,
    "updatedAt" timestamp(3) without time zone NOT NULL
);


ALTER TABLE public."Company" OWNER TO jaismacbook;

--
-- Name: Contact; Type: TABLE; Schema: public; Owner: jaismacbook
--

CREATE TABLE public."Contact" (
    id text NOT NULL,
    name text NOT NULL,
    email text,
    phone text,
    "companyId" text,
    "organizationId" text NOT NULL,
    "createdAt" timestamp(3) without time zone DEFAULT CURRENT_TIMESTAMP NOT NULL,
    "updatedAt" timestamp(3) without time zone NOT NULL
);


ALTER TABLE public."Contact" OWNER TO jaismacbook;

--
-- Name: Deal; Type: TABLE; Schema: public; Owner: jaismacbook
--

CREATE TABLE public."Deal" (
    id text NOT NULL,
    "externalId" text,
    "sourceSystem" text NOT NULL,
    name text NOT NULL,
    amount double precision NOT NULL,
    currency text NOT NULL,
    "closeDate" timestamp(3) without time zone,
    "createdAt" timestamp(3) without time zone DEFAULT CURRENT_TIMESTAMP NOT NULL,
    "updatedAt" timestamp(3) without time zone NOT NULL,
    "organizationId" text,
    "assignedToId" text,
    "companyId" text,
    "contactId" text,
    stage public."DealStage" NOT NULL,
    "leadId" text
);


ALTER TABLE public."Deal" OWNER TO jaismacbook;

--
-- Name: DealActivity; Type: TABLE; Schema: public; Owner: jaismacbook
--

CREATE TABLE public."DealActivity" (
    id text NOT NULL,
    "dealId" text NOT NULL,
    type text NOT NULL,
    message text NOT NULL,
    "oldStage" public."DealStage",
    "newStage" public."DealStage",
    "createdAt" timestamp(3) without time zone DEFAULT CURRENT_TIMESTAMP NOT NULL,
    "organizationId" text
);


ALTER TABLE public."DealActivity" OWNER TO jaismacbook;

--
-- Name: DealAssignment; Type: TABLE; Schema: public; Owner: jaismacbook
--

CREATE TABLE public."DealAssignment" (
    id text NOT NULL,
    "dealId" text NOT NULL,
    "assignedToId" text NOT NULL,
    "assignedById" text,
    "assignedAt" timestamp(3) without time zone DEFAULT CURRENT_TIMESTAMP NOT NULL
);


ALTER TABLE public."DealAssignment" OWNER TO jaismacbook;

--
-- Name: DealNote; Type: TABLE; Schema: public; Owner: jaismacbook
--

CREATE TABLE public."DealNote" (
    id text NOT NULL,
    "dealId" text NOT NULL,
    "createdById" text NOT NULL,
    note text NOT NULL,
    "createdAt" timestamp(3) without time zone DEFAULT CURRENT_TIMESTAMP NOT NULL
);


ALTER TABLE public."DealNote" OWNER TO jaismacbook;

--
-- Name: DealSnapshot; Type: TABLE; Schema: public; Owner: jaismacbook
--

CREATE TABLE public."DealSnapshot" (
    id text NOT NULL,
    "dealId" text NOT NULL,
    "asOfDate" timestamp(3) without time zone NOT NULL,
    stage text NOT NULL,
    amount double precision NOT NULL,
    currency text NOT NULL
);


ALTER TABLE public."DealSnapshot" OWNER TO jaismacbook;

--
-- Name: Email; Type: TABLE; Schema: public; Owner: jaismacbook
--

CREATE TABLE public."Email" (
    id text NOT NULL,
    "organizationId" text NOT NULL,
    "to" text NOT NULL,
    subject text NOT NULL,
    body text NOT NULL,
    "templateId" text,
    status public."EmailStatus" DEFAULT 'SENT'::public."EmailStatus" NOT NULL,
    "leadId" text,
    "dealId" text,
    "contactId" text,
    "sentById" text,
    "createdAt" timestamp(3) without time zone DEFAULT CURRENT_TIMESTAMP NOT NULL,
    "providerMessageId" text
);


ALTER TABLE public."Email" OWNER TO jaismacbook;

--
-- Name: EmailTemplate; Type: TABLE; Schema: public; Owner: jaismacbook
--

CREATE TABLE public."EmailTemplate" (
    id text NOT NULL,
    "organizationId" text NOT NULL,
    name text NOT NULL,
    subject text NOT NULL,
    body text NOT NULL,
    "createdAt" timestamp(3) without time zone DEFAULT CURRENT_TIMESTAMP NOT NULL,
    "updatedAt" timestamp(3) without time zone NOT NULL
);


ALTER TABLE public."EmailTemplate" OWNER TO jaismacbook;

--
-- Name: Employee; Type: TABLE; Schema: public; Owner: jaismacbook
--

CREATE TABLE public."Employee" (
    id text NOT NULL,
    "organizationId" text NOT NULL,
    "userId" text NOT NULL,
    department text NOT NULL,
    "joinDate" timestamp(3) without time zone NOT NULL,
    salary double precision NOT NULL,
    "createdAt" timestamp(3) without time zone DEFAULT CURRENT_TIMESTAMP NOT NULL,
    "updatedAt" timestamp(3) without time zone NOT NULL
);


ALTER TABLE public."Employee" OWNER TO jaismacbook;

--
-- Name: Expense; Type: TABLE; Schema: public; Owner: jaismacbook
--

CREATE TABLE public."Expense" (
    id text NOT NULL,
    "externalId" text,
    "sourceSystem" text NOT NULL,
    date timestamp(3) without time zone NOT NULL,
    amount double precision NOT NULL,
    currency text NOT NULL,
    category text,
    "createdAt" timestamp(3) without time zone DEFAULT CURRENT_TIMESTAMP NOT NULL,
    "organizationId" text
);


ALTER TABLE public."Expense" OWNER TO jaismacbook;

--
-- Name: FileUpload; Type: TABLE; Schema: public; Owner: jaismacbook
--

CREATE TABLE public."FileUpload" (
    id text NOT NULL,
    "organizationId" text NOT NULL,
    "uploadedById" text NOT NULL,
    "fileName" text NOT NULL,
    "fileType" text NOT NULL,
    "fileSize" integer NOT NULL,
    "s3Key" text NOT NULL,
    "s3Url" text NOT NULL,
    "detectedType" public."FileDetectedType" DEFAULT 'unknown'::public."FileDetectedType" NOT NULL,
    status public."FileUploadStatus" DEFAULT 'PROCESSING'::public."FileUploadStatus" NOT NULL,
    "rowsTotal" integer DEFAULT 0 NOT NULL,
    "leadsCreated" integer DEFAULT 0 NOT NULL,
    "rowsIngested" integer DEFAULT 0 NOT NULL,
    "errorMessage" text,
    "processedAt" timestamp(3) without time zone,
    "createdAt" timestamp(3) without time zone DEFAULT CURRENT_TIMESTAMP NOT NULL,
    "updatedAt" timestamp(3) without time zone NOT NULL
);


ALTER TABLE public."FileUpload" OWNER TO jaismacbook;

--
-- Name: FinanceExpense; Type: TABLE; Schema: public; Owner: jaismacbook
--

CREATE TABLE public."FinanceExpense" (
    id text NOT NULL,
    "organizationId" text NOT NULL,
    "submittedById" text NOT NULL,
    category public."FinanceExpenseCategory" NOT NULL,
    status public."FinanceExpenseStatus" DEFAULT 'PENDING'::public."FinanceExpenseStatus" NOT NULL,
    amount double precision NOT NULL,
    description text,
    "expenseDate" timestamp(3) without time zone NOT NULL,
    "createdAt" timestamp(3) without time zone DEFAULT CURRENT_TIMESTAMP NOT NULL,
    "updatedAt" timestamp(3) without time zone NOT NULL
);


ALTER TABLE public."FinanceExpense" OWNER TO jaismacbook;

--
-- Name: ForecastSnapshot; Type: TABLE; Schema: public; Owner: jaismacbook
--

CREATE TABLE public."ForecastSnapshot" (
    id text NOT NULL,
    metric text NOT NULL,
    "horizonDays" integer NOT NULL,
    "asOfDate" timestamp(3) without time zone NOT NULL,
    "forecastJson" jsonb NOT NULL
);


ALTER TABLE public."ForecastSnapshot" OWNER TO jaismacbook;

--
-- Name: Inventory; Type: TABLE; Schema: public; Owner: jaismacbook
--

CREATE TABLE public."Inventory" (
    id text NOT NULL,
    "externalId" text,
    "sourceSystem" text NOT NULL,
    sku text NOT NULL,
    name text NOT NULL,
    quantity integer NOT NULL,
    "safetyStock" integer NOT NULL,
    "unitCost" double precision NOT NULL,
    currency text NOT NULL,
    "createdAt" timestamp(3) without time zone DEFAULT CURRENT_TIMESTAMP NOT NULL,
    "organizationId" text
);


ALTER TABLE public."Inventory" OWNER TO jaismacbook;

--
-- Name: InventorySnapshot; Type: TABLE; Schema: public; Owner: jaismacbook
--

CREATE TABLE public."InventorySnapshot" (
    id text NOT NULL,
    "inventoryId" text NOT NULL,
    "asOfDate" timestamp(3) without time zone NOT NULL,
    quantity integer NOT NULL
);


ALTER TABLE public."InventorySnapshot" OWNER TO jaismacbook;

--
-- Name: Invoice; Type: TABLE; Schema: public; Owner: jaismacbook
--

CREATE TABLE public."Invoice" (
    id text NOT NULL,
    "organizationId" text NOT NULL,
    "clientName" text NOT NULL,
    "dueDate" timestamp(3) without time zone NOT NULL,
    status public."InvoiceStatus" NOT NULL,
    "createdAt" timestamp(3) without time zone DEFAULT CURRENT_TIMESTAMP NOT NULL,
    "updatedAt" timestamp(3) without time zone NOT NULL
);


ALTER TABLE public."Invoice" OWNER TO jaismacbook;

--
-- Name: InvoiceItem; Type: TABLE; Schema: public; Owner: jaismacbook
--

CREATE TABLE public."InvoiceItem" (
    id text NOT NULL,
    "invoiceId" text NOT NULL,
    description text NOT NULL,
    quantity integer NOT NULL,
    price double precision NOT NULL,
    "createdAt" timestamp(3) without time zone DEFAULT CURRENT_TIMESTAMP NOT NULL
);


ALTER TABLE public."InvoiceItem" OWNER TO jaismacbook;

--
-- Name: Lead; Type: TABLE; Schema: public; Owner: jaismacbook
--

CREATE TABLE public."Lead" (
    id text NOT NULL,
    "organizationId" text NOT NULL,
    name text NOT NULL,
    phone text,
    email text,
    company text,
    city text,
    source text,
    status public."LeadStatus" DEFAULT 'NEW'::public."LeadStatus" NOT NULL,
    "assignedToId" text,
    "createdAt" timestamp(3) without time zone DEFAULT CURRENT_TIMESTAMP NOT NULL,
    "updatedAt" timestamp(3) without time zone NOT NULL
);


ALTER TABLE public."Lead" OWNER TO jaismacbook;

--
-- Name: LeadActivity; Type: TABLE; Schema: public; Owner: jaismacbook
--

CREATE TABLE public."LeadActivity" (
    id text NOT NULL,
    "leadId" text NOT NULL,
    type public."LeadActivityType" NOT NULL,
    message text NOT NULL,
    "createdById" text,
    metadata jsonb,
    "createdAt" timestamp(3) without time zone DEFAULT CURRENT_TIMESTAMP NOT NULL
);


ALTER TABLE public."LeadActivity" OWNER TO jaismacbook;

--
-- Name: LeadAssignment; Type: TABLE; Schema: public; Owner: jaismacbook
--

CREATE TABLE public."LeadAssignment" (
    id text NOT NULL,
    "leadId" text NOT NULL,
    "assignedToId" text NOT NULL,
    "assignedById" text,
    "assignedAt" timestamp(3) without time zone DEFAULT CURRENT_TIMESTAMP NOT NULL
);


ALTER TABLE public."LeadAssignment" OWNER TO jaismacbook;

--
-- Name: LeadNote; Type: TABLE; Schema: public; Owner: jaismacbook
--

CREATE TABLE public."LeadNote" (
    id text NOT NULL,
    "leadId" text NOT NULL,
    "createdById" text NOT NULL,
    note text NOT NULL,
    "createdAt" timestamp(3) without time zone DEFAULT CURRENT_TIMESTAMP NOT NULL
);


ALTER TABLE public."LeadNote" OWNER TO jaismacbook;

--
-- Name: LeadStatusHistory; Type: TABLE; Schema: public; Owner: jaismacbook
--

CREATE TABLE public."LeadStatusHistory" (
    id text NOT NULL,
    "leadId" text NOT NULL,
    "fromStatus" public."LeadStatus",
    "toStatus" public."LeadStatus" NOT NULL,
    "changedAt" timestamp(3) without time zone DEFAULT CURRENT_TIMESTAMP NOT NULL
);


ALTER TABLE public."LeadStatusHistory" OWNER TO jaismacbook;

--
-- Name: LeadTag; Type: TABLE; Schema: public; Owner: jaismacbook
--

CREATE TABLE public."LeadTag" (
    id text NOT NULL,
    "leadId" text NOT NULL,
    label text NOT NULL,
    "createdAt" timestamp(3) without time zone DEFAULT CURRENT_TIMESTAMP NOT NULL
);


ALTER TABLE public."LeadTag" OWNER TO jaismacbook;

--
-- Name: LeaveRequest; Type: TABLE; Schema: public; Owner: jaismacbook
--

CREATE TABLE public."LeaveRequest" (
    id text NOT NULL,
    "employeeId" text NOT NULL,
    "startDate" timestamp(3) without time zone NOT NULL,
    "endDate" timestamp(3) without time zone NOT NULL,
    reason text NOT NULL,
    type public."LeaveType" NOT NULL,
    status public."LeaveStatus" DEFAULT 'PENDING'::public."LeaveStatus" NOT NULL,
    "approvedBy" text,
    "approvedAt" timestamp(3) without time zone,
    "createdAt" timestamp(3) without time zone DEFAULT CURRENT_TIMESTAMP NOT NULL,
    "updatedAt" timestamp(3) without time zone NOT NULL
);


ALTER TABLE public."LeaveRequest" OWNER TO jaismacbook;

--
-- Name: MarketingSpend; Type: TABLE; Schema: public; Owner: jaismacbook
--

CREATE TABLE public."MarketingSpend" (
    id text NOT NULL,
    "externalId" text,
    "sourceSystem" text NOT NULL,
    date timestamp(3) without time zone NOT NULL,
    channel text NOT NULL,
    campaign text,
    amount double precision NOT NULL,
    currency text NOT NULL,
    "createdAt" timestamp(3) without time zone DEFAULT CURRENT_TIMESTAMP NOT NULL,
    "organizationId" text
);


ALTER TABLE public."MarketingSpend" OWNER TO jaismacbook;

--
-- Name: Meeting; Type: TABLE; Schema: public; Owner: jaismacbook
--

CREATE TABLE public."Meeting" (
    id text NOT NULL,
    "organizationId" text NOT NULL,
    title text NOT NULL,
    "startTime" timestamp(3) without time zone NOT NULL,
    "endTime" timestamp(3) without time zone NOT NULL,
    location text,
    "meetingLink" text,
    attendees jsonb,
    "leadId" text,
    "dealId" text,
    "contactId" text,
    "createdAt" timestamp(3) without time zone DEFAULT CURRENT_TIMESTAMP NOT NULL,
    "updatedAt" timestamp(3) without time zone NOT NULL
);


ALTER TABLE public."Meeting" OWNER TO jaismacbook;

--
-- Name: Organization; Type: TABLE; Schema: public; Owner: jaismacbook
--

CREATE TABLE public."Organization" (
    id text NOT NULL,
    name text NOT NULL,
    slug text NOT NULL,
    "isActive" boolean DEFAULT true NOT NULL,
    "createdAt" timestamp(3) without time zone DEFAULT CURRENT_TIMESTAMP NOT NULL,
    "updatedAt" timestamp(3) without time zone NOT NULL
);


ALTER TABLE public."Organization" OWNER TO jaismacbook;

--
-- Name: OrganizationMembership; Type: TABLE; Schema: public; Owner: jaismacbook
--

CREATE TABLE public."OrganizationMembership" (
    id text NOT NULL,
    "organizationId" text NOT NULL,
    "userId" text NOT NULL,
    "roleId" text NOT NULL,
    "isActive" boolean DEFAULT true NOT NULL,
    "createdAt" timestamp(3) without time zone DEFAULT CURRENT_TIMESTAMP NOT NULL,
    "updatedAt" timestamp(3) without time zone NOT NULL
);


ALTER TABLE public."OrganizationMembership" OWNER TO jaismacbook;

--
-- Name: Recommendation; Type: TABLE; Schema: public; Owner: jaismacbook
--

CREATE TABLE public."Recommendation" (
    id text NOT NULL,
    type text NOT NULL,
    title text NOT NULL,
    description text NOT NULL,
    confidence double precision NOT NULL,
    "financialImpact" double precision NOT NULL,
    justification text NOT NULL,
    "createdAt" timestamp(3) without time zone DEFAULT CURRENT_TIMESTAMP NOT NULL,
    metadata jsonb
);


ALTER TABLE public."Recommendation" OWNER TO jaismacbook;

--
-- Name: RefreshToken; Type: TABLE; Schema: public; Owner: jaismacbook
--

CREATE TABLE public."RefreshToken" (
    id text NOT NULL,
    "organizationId" text,
    "userId" text NOT NULL,
    "tokenHash" text NOT NULL,
    "expiresAt" timestamp(3) without time zone NOT NULL,
    "revokedAt" timestamp(3) without time zone,
    "createdAt" timestamp(3) without time zone DEFAULT CURRENT_TIMESTAMP NOT NULL
);


ALTER TABLE public."RefreshToken" OWNER TO jaismacbook;

--
-- Name: Revenue; Type: TABLE; Schema: public; Owner: jaismacbook
--

CREATE TABLE public."Revenue" (
    id text NOT NULL,
    "externalId" text,
    "sourceSystem" text NOT NULL,
    date timestamp(3) without time zone NOT NULL,
    amount double precision NOT NULL,
    currency text NOT NULL,
    segment text,
    "createdAt" timestamp(3) without time zone DEFAULT CURRENT_TIMESTAMP NOT NULL,
    "organizationId" text
);


ALTER TABLE public."Revenue" OWNER TO jaismacbook;

--
-- Name: Role; Type: TABLE; Schema: public; Owner: jaismacbook
--

CREATE TABLE public."Role" (
    id text NOT NULL,
    name text NOT NULL,
    description text,
    "createdAt" timestamp(3) without time zone DEFAULT CURRENT_TIMESTAMP NOT NULL,
    "updatedAt" timestamp(3) without time zone NOT NULL
);


ALTER TABLE public."Role" OWNER TO jaismacbook;

--
-- Name: SavedFilter; Type: TABLE; Schema: public; Owner: jaismacbook
--

CREATE TABLE public."SavedFilter" (
    id text NOT NULL,
    "organizationId" text NOT NULL,
    "userId" text NOT NULL,
    name text NOT NULL,
    "filterJson" jsonb NOT NULL,
    "isShared" boolean DEFAULT false NOT NULL,
    "createdAt" timestamp(3) without time zone DEFAULT CURRENT_TIMESTAMP NOT NULL,
    "updatedAt" timestamp(3) without time zone NOT NULL
);


ALTER TABLE public."SavedFilter" OWNER TO jaismacbook;

--
-- Name: Task; Type: TABLE; Schema: public; Owner: jaismacbook
--

CREATE TABLE public."Task" (
    id text NOT NULL,
    "organizationId" text NOT NULL,
    title text NOT NULL,
    description text,
    "assignedToId" text,
    "dueDate" timestamp(3) without time zone,
    priority public."TaskPriority" DEFAULT 'MEDIUM'::public."TaskPriority" NOT NULL,
    status public."TaskStatus" DEFAULT 'TODO'::public."TaskStatus" NOT NULL,
    "leadId" text,
    "dealId" text,
    "projectId" text,
    "createdAt" timestamp(3) without time zone DEFAULT CURRENT_TIMESTAMP NOT NULL,
    "updatedAt" timestamp(3) without time zone NOT NULL
);


ALTER TABLE public."Task" OWNER TO jaismacbook;

--
-- Name: User; Type: TABLE; Schema: public; Owner: jaismacbook
--

CREATE TABLE public."User" (
    id text NOT NULL,
    email text NOT NULL,
    password text NOT NULL,
    name text NOT NULL,
    designation text,
    "companyName" text,
    "companyAbout" text,
    "businessType" text,
    "createdAt" timestamp(3) without time zone DEFAULT CURRENT_TIMESTAMP NOT NULL,
    "updatedAt" timestamp(3) without time zone NOT NULL,
    "roleId" text NOT NULL,
    "organizationId" text
);


ALTER TABLE public."User" OWNER TO jaismacbook;

--
-- Name: WhatsAppConversation; Type: TABLE; Schema: public; Owner: jaismacbook
--

CREATE TABLE public."WhatsAppConversation" (
    id text NOT NULL,
    "organizationId" text NOT NULL,
    "phoneNumber" text NOT NULL,
    "customerName" text,
    "createdAt" timestamp(3) without time zone DEFAULT CURRENT_TIMESTAMP NOT NULL,
    "updatedAt" timestamp(3) without time zone NOT NULL,
    "contactId" text,
    "dealId" text,
    "leadId" text,
    "metaPhoneNumberId" text
);


ALTER TABLE public."WhatsAppConversation" OWNER TO jaismacbook;

--
-- Name: WhatsAppMessage; Type: TABLE; Schema: public; Owner: jaismacbook
--

CREATE TABLE public."WhatsAppMessage" (
    id text NOT NULL,
    "conversationId" text NOT NULL,
    message text NOT NULL,
    "metaId" text,
    "createdAt" timestamp(3) without time zone DEFAULT CURRENT_TIMESTAMP NOT NULL,
    direction public."WhatsAppDirection" NOT NULL
);


ALTER TABLE public."WhatsAppMessage" OWNER TO jaismacbook;

--
-- Name: _prisma_migrations; Type: TABLE; Schema: public; Owner: jaismacbook
--

CREATE TABLE public._prisma_migrations (
    id character varying(36) NOT NULL,
    checksum character varying(64) NOT NULL,
    finished_at timestamp with time zone,
    migration_name character varying(255) NOT NULL,
    logs text,
    rolled_back_at timestamp with time zone,
    started_at timestamp with time zone DEFAULT now() NOT NULL,
    applied_steps_count integer DEFAULT 0 NOT NULL
);


ALTER TABLE public._prisma_migrations OWNER TO jaismacbook;

--
-- Data for Name: Activity; Type: TABLE DATA; Schema: public; Owner: jaismacbook
--

COPY public."Activity" (id, "organizationId", "entityType", "entityId", type, message, "createdById", metadata, "createdAt") FROM stdin;
\.


--
-- Data for Name: Attendance; Type: TABLE DATA; Schema: public; Owner: jaismacbook
--

COPY public."Attendance" (id, "employeeId", "attendanceDate", "checkIn", "checkOut", "createdAt", "updatedAt") FROM stdin;
\.


--
-- Data for Name: AuditLog; Type: TABLE DATA; Schema: public; Owner: jaismacbook
--

COPY public."AuditLog" (id, "userId", action, metadata, "createdAt", "organizationId") FROM stdin;
\.


--
-- Data for Name: Call; Type: TABLE DATA; Schema: public; Owner: jaismacbook
--

COPY public."Call" (id, "organizationId", "contactId", duration, outcome, notes, "createdAt") FROM stdin;
\.


--
-- Data for Name: ChatMessage; Type: TABLE DATA; Schema: public; Owner: jaismacbook
--

COPY public."ChatMessage" (id, "sessionId", role, content, provider, model, "createdAt") FROM stdin;
\.


--
-- Data for Name: ChatSession; Type: TABLE DATA; Schema: public; Owner: jaismacbook
--

COPY public."ChatSession" (id, "userId", title, "createdAt", "updatedAt", "organizationId") FROM stdin;
\.


--
-- Data for Name: Company; Type: TABLE DATA; Schema: public; Owner: jaismacbook
--

COPY public."Company" (id, name, industry, website, "organizationId", "createdAt", "updatedAt") FROM stdin;
\.


--
-- Data for Name: Contact; Type: TABLE DATA; Schema: public; Owner: jaismacbook
--

COPY public."Contact" (id, name, email, phone, "companyId", "organizationId", "createdAt", "updatedAt") FROM stdin;
\.


--
-- Data for Name: Deal; Type: TABLE DATA; Schema: public; Owner: jaismacbook
--

COPY public."Deal" (id, "externalId", "sourceSystem", name, amount, currency, "closeDate", "createdAt", "updatedAt", "organizationId", "assignedToId", "companyId", "contactId", stage, "leadId") FROM stdin;
\.


--
-- Data for Name: DealActivity; Type: TABLE DATA; Schema: public; Owner: jaismacbook
--

COPY public."DealActivity" (id, "dealId", type, message, "oldStage", "newStage", "createdAt", "organizationId") FROM stdin;
\.


--
-- Data for Name: DealAssignment; Type: TABLE DATA; Schema: public; Owner: jaismacbook
--

COPY public."DealAssignment" (id, "dealId", "assignedToId", "assignedById", "assignedAt") FROM stdin;
\.


--
-- Data for Name: DealNote; Type: TABLE DATA; Schema: public; Owner: jaismacbook
--

COPY public."DealNote" (id, "dealId", "createdById", note, "createdAt") FROM stdin;
\.


--
-- Data for Name: DealSnapshot; Type: TABLE DATA; Schema: public; Owner: jaismacbook
--

COPY public."DealSnapshot" (id, "dealId", "asOfDate", stage, amount, currency) FROM stdin;
\.


--
-- Data for Name: Email; Type: TABLE DATA; Schema: public; Owner: jaismacbook
--

COPY public."Email" (id, "organizationId", "to", subject, body, "templateId", status, "leadId", "dealId", "contactId", "sentById", "createdAt", "providerMessageId") FROM stdin;
\.


--
-- Data for Name: EmailTemplate; Type: TABLE DATA; Schema: public; Owner: jaismacbook
--

COPY public."EmailTemplate" (id, "organizationId", name, subject, body, "createdAt", "updatedAt") FROM stdin;
\.


--
-- Data for Name: Employee; Type: TABLE DATA; Schema: public; Owner: jaismacbook
--

COPY public."Employee" (id, "organizationId", "userId", department, "joinDate", salary, "createdAt", "updatedAt") FROM stdin;
\.


--
-- Data for Name: Expense; Type: TABLE DATA; Schema: public; Owner: jaismacbook
--

COPY public."Expense" (id, "externalId", "sourceSystem", date, amount, currency, category, "createdAt", "organizationId") FROM stdin;
\.


--
-- Data for Name: FileUpload; Type: TABLE DATA; Schema: public; Owner: jaismacbook
--

COPY public."FileUpload" (id, "organizationId", "uploadedById", "fileName", "fileType", "fileSize", "s3Key", "s3Url", "detectedType", status, "rowsTotal", "leadsCreated", "rowsIngested", "errorMessage", "processedAt", "createdAt", "updatedAt") FROM stdin;
\.


--
-- Data for Name: FinanceExpense; Type: TABLE DATA; Schema: public; Owner: jaismacbook
--

COPY public."FinanceExpense" (id, "organizationId", "submittedById", category, status, amount, description, "expenseDate", "createdAt", "updatedAt") FROM stdin;
\.


--
-- Data for Name: ForecastSnapshot; Type: TABLE DATA; Schema: public; Owner: jaismacbook
--

COPY public."ForecastSnapshot" (id, metric, "horizonDays", "asOfDate", "forecastJson") FROM stdin;
\.


--
-- Data for Name: Inventory; Type: TABLE DATA; Schema: public; Owner: jaismacbook
--

COPY public."Inventory" (id, "externalId", "sourceSystem", sku, name, quantity, "safetyStock", "unitCost", currency, "createdAt", "organizationId") FROM stdin;
\.


--
-- Data for Name: InventorySnapshot; Type: TABLE DATA; Schema: public; Owner: jaismacbook
--

COPY public."InventorySnapshot" (id, "inventoryId", "asOfDate", quantity) FROM stdin;
\.


--
-- Data for Name: Invoice; Type: TABLE DATA; Schema: public; Owner: jaismacbook
--

COPY public."Invoice" (id, "organizationId", "clientName", "dueDate", status, "createdAt", "updatedAt") FROM stdin;
\.


--
-- Data for Name: InvoiceItem; Type: TABLE DATA; Schema: public; Owner: jaismacbook
--

COPY public."InvoiceItem" (id, "invoiceId", description, quantity, price, "createdAt") FROM stdin;
\.


--
-- Data for Name: Lead; Type: TABLE DATA; Schema: public; Owner: jaismacbook
--

COPY public."Lead" (id, "organizationId", name, phone, email, company, city, source, status, "assignedToId", "createdAt", "updatedAt") FROM stdin;
\.


--
-- Data for Name: LeadActivity; Type: TABLE DATA; Schema: public; Owner: jaismacbook
--

COPY public."LeadActivity" (id, "leadId", type, message, "createdById", metadata, "createdAt") FROM stdin;
\.


--
-- Data for Name: LeadAssignment; Type: TABLE DATA; Schema: public; Owner: jaismacbook
--

COPY public."LeadAssignment" (id, "leadId", "assignedToId", "assignedById", "assignedAt") FROM stdin;
\.


--
-- Data for Name: LeadNote; Type: TABLE DATA; Schema: public; Owner: jaismacbook
--

COPY public."LeadNote" (id, "leadId", "createdById", note, "createdAt") FROM stdin;
\.


--
-- Data for Name: LeadStatusHistory; Type: TABLE DATA; Schema: public; Owner: jaismacbook
--

COPY public."LeadStatusHistory" (id, "leadId", "fromStatus", "toStatus", "changedAt") FROM stdin;
\.


--
-- Data for Name: LeadTag; Type: TABLE DATA; Schema: public; Owner: jaismacbook
--

COPY public."LeadTag" (id, "leadId", label, "createdAt") FROM stdin;
\.


--
-- Data for Name: LeaveRequest; Type: TABLE DATA; Schema: public; Owner: jaismacbook
--

COPY public."LeaveRequest" (id, "employeeId", "startDate", "endDate", reason, type, status, "approvedBy", "approvedAt", "createdAt", "updatedAt") FROM stdin;
\.


--
-- Data for Name: MarketingSpend; Type: TABLE DATA; Schema: public; Owner: jaismacbook
--

COPY public."MarketingSpend" (id, "externalId", "sourceSystem", date, channel, campaign, amount, currency, "createdAt", "organizationId") FROM stdin;
\.


--
-- Data for Name: Meeting; Type: TABLE DATA; Schema: public; Owner: jaismacbook
--

COPY public."Meeting" (id, "organizationId", title, "startTime", "endTime", location, "meetingLink", attendees, "leadId", "dealId", "contactId", "createdAt", "updatedAt") FROM stdin;
\.


--
-- Data for Name: Organization; Type: TABLE DATA; Schema: public; Owner: jaismacbook
--

COPY public."Organization" (id, name, slug, "isActive", "createdAt", "updatedAt") FROM stdin;
\.


--
-- Data for Name: OrganizationMembership; Type: TABLE DATA; Schema: public; Owner: jaismacbook
--

COPY public."OrganizationMembership" (id, "organizationId", "userId", "roleId", "isActive", "createdAt", "updatedAt") FROM stdin;
\.


--
-- Data for Name: Recommendation; Type: TABLE DATA; Schema: public; Owner: jaismacbook
--

COPY public."Recommendation" (id, type, title, description, confidence, "financialImpact", justification, "createdAt", metadata) FROM stdin;
\.


--
-- Data for Name: RefreshToken; Type: TABLE DATA; Schema: public; Owner: jaismacbook
--

COPY public."RefreshToken" (id, "organizationId", "userId", "tokenHash", "expiresAt", "revokedAt", "createdAt") FROM stdin;
\.


--
-- Data for Name: Revenue; Type: TABLE DATA; Schema: public; Owner: jaismacbook
--

COPY public."Revenue" (id, "externalId", "sourceSystem", date, amount, currency, segment, "createdAt", "organizationId") FROM stdin;
\.


--
-- Data for Name: Role; Type: TABLE DATA; Schema: public; Owner: jaismacbook
--

COPY public."Role" (id, name, description, "createdAt", "updatedAt") FROM stdin;
role_admin	ADMIN	Administrator role	2026-06-11 19:33:30.665	2026-06-11 19:33:30.665
role_ceo	CEO	Chief Executive Officer	2026-06-11 19:33:30.665	2026-06-11 19:33:30.665
role_cfo	CFO	Chief Financial Officer	2026-06-11 19:33:30.665	2026-06-11 19:33:30.665
role_sales_head	SALES_HEAD	Sales Head	2026-06-11 19:33:30.665	2026-06-11 19:33:30.665
role_operations_head	OPERATIONS_HEAD	Operations Head	2026-06-11 19:33:30.665	2026-06-11 19:33:30.665
role_manager	MANAGER	Manager role	2026-06-11 19:33:30.674	2026-06-11 19:33:30.674
role_sales_user	SALES_USER	Sales user role	2026-06-11 19:33:30.674	2026-06-11 19:33:30.674
\.


--
-- Data for Name: SavedFilter; Type: TABLE DATA; Schema: public; Owner: jaismacbook
--

COPY public."SavedFilter" (id, "organizationId", "userId", name, "filterJson", "isShared", "createdAt", "updatedAt") FROM stdin;
\.


--
-- Data for Name: Task; Type: TABLE DATA; Schema: public; Owner: jaismacbook
--

COPY public."Task" (id, "organizationId", title, description, "assignedToId", "dueDate", priority, status, "leadId", "dealId", "projectId", "createdAt", "updatedAt") FROM stdin;
\.


--
-- Data for Name: User; Type: TABLE DATA; Schema: public; Owner: jaismacbook
--

COPY public."User" (id, email, password, name, designation, "companyName", "companyAbout", "businessType", "createdAt", "updatedAt", "roleId", "organizationId") FROM stdin;
\.


--
-- Data for Name: WhatsAppConversation; Type: TABLE DATA; Schema: public; Owner: jaismacbook
--

COPY public."WhatsAppConversation" (id, "organizationId", "phoneNumber", "customerName", "createdAt", "updatedAt", "contactId", "dealId", "leadId", "metaPhoneNumberId") FROM stdin;
\.


--
-- Data for Name: WhatsAppMessage; Type: TABLE DATA; Schema: public; Owner: jaismacbook
--

COPY public."WhatsAppMessage" (id, "conversationId", message, "metaId", "createdAt", direction) FROM stdin;
\.


--
-- Data for Name: _prisma_migrations; Type: TABLE DATA; Schema: public; Owner: jaismacbook
--

COPY public._prisma_migrations (id, checksum, finished_at, migration_name, logs, rolled_back_at, started_at, applied_steps_count) FROM stdin;
a3789383-9a78-437b-b958-f5485f28303e	fc809db822e912c640845f84124c3027533f80f15fc49c97b29c6a10e32ea0bc	2026-06-11 19:33:30.663118+05:30	20260227202124_add_user_profile_fields	\N	\N	2026-06-11 19:33:30.591095+05:30	1
2758a28a-a195-4764-a61b-d08ad3c79fb9	750645782e81b9304262eb31fb7216a0e3930668d12089f12c82dde95d6a430c	2026-06-11 19:33:30.775309+05:30	20260604090038_deal_crm_upgrade	\N	\N	2026-06-11 19:33:30.761993+05:30	1
95832b6c-fdf0-4154-ae56-7df5e416151a	9c2b9b99d55b6b0e80cc05aede70583989cdd6a5b565b79c623f4febf84a99ee	2026-06-11 19:33:30.668315+05:30	20260417061658_add_roles_table	\N	\N	2026-06-11 19:33:30.663705+05:30	1
9647d23a-b0bb-4e53-a5d7-a8466ffedff0	33f1662af3bed382749de8e6d0f9d5c7e2c4173df75be9760829533ff5e6f4e0	2026-06-11 19:33:30.67253+05:30	20260425083000_add_chat_tables	\N	\N	2026-06-11 19:33:30.668726+05:30	1
9eaa0897-5627-47ea-ba58-762a8c944473	b9e82bde8c221dd8bc231e059db174fe5d85aa94bf0993912f447eebf036bf07	2026-06-11 19:33:30.704084+05:30	20260428001000_add_tenant_foundation	\N	\N	2026-06-11 19:33:30.673713+05:30	1
bf740dfc-1842-42ca-b083-435c2a0b491a	29ea10d619cda12c76e5d9deacef9a666ee690706a91370bc0bc57b6b8196c99	2026-06-11 19:33:30.779055+05:30	20260605133422_add_activity	\N	\N	2026-06-11 19:33:30.775736+05:30	1
6bb45918-cd94-4cee-b26d-501ad144191a	643e4e8c5b6eadb4ad2ac168a7939f79c04be0c4ce6d69609babf711fd3a969c	2026-06-11 19:33:30.723687+05:30	20260428140000_add_lead_module	\N	\N	2026-06-11 19:33:30.704511+05:30	1
691e61d0-33ab-4297-9e9d-ad9730c290ba	f8cdd93e0a127f6436ccc27a9d21e7b382c17f19d53e324dd42d9154a6185ca1	2026-06-11 19:33:30.729806+05:30	20260514000000_add_file_uploads	\N	\N	2026-06-11 19:33:30.724429+05:30	1
c83809d1-dac5-4303-a712-59a5d5b50728	cc7d37055e6745a598e34c6611814e746f4bcb06d55665f2ae9a94622e61bf6c	2026-06-11 19:39:20.679017+05:30	20260611140920_add_meetings	\N	\N	2026-06-11 19:39:20.665322+05:30	1
91e71657-4258-435f-a6b0-ef7ef3d18775	eca4553b2cd9b4fcb6fcb53fb138fe15f30d10ae0b1ec221f801a20d81eb2c53	2026-06-11 19:33:30.731614+05:30	20260531080709_init	\N	\N	2026-06-11 19:33:30.730246+05:30	1
6e43e5c9-9456-4621-b612-90d318f2b4bf	38d30d6c5f2e5b07f9b9e686e4d3cbf65f8028cd03c34e8fc16e7dbed59e51ec	2026-06-11 19:33:30.786543+05:30	20260608110201_deal_notes_added	\N	\N	2026-06-11 19:33:30.779685+05:30	1
0f27a6a3-63b0-4a6c-9cb6-1d69623b91b5	e7f33658e6f7627bd8312f7e9c4e9e5046cbe47cb6a0935b6e146d26be1d3ac2	2026-06-11 19:33:30.734817+05:30	20260601063022_add_contact	\N	\N	2026-06-11 19:33:30.732075+05:30	1
f03fe7ce-0e6a-4950-901d-d9282ee3acc2	d1c0c5833edd8a390be54702e50f0d29cd335e8b79f7117caf0da81580d8d66a	2026-06-11 19:33:30.741525+05:30	20260602142453_add_task_module	\N	\N	2026-06-11 19:33:30.735377+05:30	1
a2066917-29ce-45a6-b6a7-0a705bfc73a6	86184261a4bd2e48542c54589b03bbb83017e39772350fe53b13c97a9d79e381	2026-06-11 19:33:30.746338+05:30	20260602150036_add_company	\N	\N	2026-06-11 19:33:30.742709+05:30	1
8aedd07f-ccab-48de-9d20-490d358c7bf4	9582e199ca1a96d60897fe26e408b1e4b8a9c2e7ebfbdc09d7d790b17c69815e	2026-06-11 19:33:30.836721+05:30	20260609085046_add_whatsapp_module	\N	\N	2026-06-11 19:33:30.7873+05:30	1
c62c3ae8-b38b-4271-94aa-3991ce957f57	b4edd616aa91bfca4e07413b8532db4edd3ece304d8abbebb41a16b0c5058c5a	2026-06-11 19:33:30.75266+05:30	20260602154919_add_hr_models	\N	\N	2026-06-11 19:33:30.746757+05:30	1
d2d7f7da-54f9-4387-a33a-593bc2759dbf	dec9c1896fb3d1b7677632896e447d8e44a80e357cb2566edf09d740094200f9	2026-06-11 19:33:30.757924+05:30	20260603065347_add_email_module	\N	\N	2026-06-11 19:33:30.753047+05:30	1
56f4cf80-ff18-410c-885b-e9aa46c81a11	444b850ff5edd500a2e7e2ac2fb421e89663faae62072f4135f7caa894983b39	2026-06-11 19:33:30.761602+05:30	20260604075913_add_email_templates	\N	\N	2026-06-11 19:33:30.758251+05:30	1
a98fe514-e182-436b-a93f-0af44c1faa8e	e2315b747e36d357a240d132ff402f43e7ab678c19908415b244b36ef9d079eb	2026-06-11 19:33:30.859053+05:30	20260609090000_add_invoice_module	\N	\N	2026-06-11 19:33:30.837344+05:30	1
eee8af08-723e-4c9b-9e66-9b4a4c47105c	2612d4c02dde1e9906dff43b8efed67ca7fa96991b2bff952641b8da42a4b727	2026-06-11 19:33:30.867184+05:30	20260610000100_add_finance_expense_module	\N	\N	2026-06-11 19:33:30.859664+05:30	1
c8c63ed6-5c30-45f1-9e10-5ed47606dc42	715e4b91a2d63d0917b889264a9d13ec929dcd4eff6294954df6cdd514a1886e	2026-06-11 19:33:30.874422+05:30	20260610121508_add_meta_phone_number_id	\N	\N	2026-06-11 19:33:30.867693+05:30	1
fdf17d20-5de6-4a26-90cd-13f3db98c33d	ca22d62bf9f6b8eeab645538b2614bbad1931e0f323d47fd445d67b76bd992a5	2026-06-11 19:33:30.881202+05:30	20260610141103_add_call_logs	\N	\N	2026-06-11 19:33:30.875035+05:30	1
f87db194-19de-4f65-ab6c-f87b879bdc7a	e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855	2026-06-11 19:33:30.882035+05:30	20260611125516_add_meetings	\N	\N	2026-06-11 19:33:30.881447+05:30	1
\.


--
-- Name: Activity Activity_pkey; Type: CONSTRAINT; Schema: public; Owner: jaismacbook
--

ALTER TABLE ONLY public."Activity"
    ADD CONSTRAINT "Activity_pkey" PRIMARY KEY (id);


--
-- Name: Attendance Attendance_pkey; Type: CONSTRAINT; Schema: public; Owner: jaismacbook
--

ALTER TABLE ONLY public."Attendance"
    ADD CONSTRAINT "Attendance_pkey" PRIMARY KEY (id);


--
-- Name: AuditLog AuditLog_pkey; Type: CONSTRAINT; Schema: public; Owner: jaismacbook
--

ALTER TABLE ONLY public."AuditLog"
    ADD CONSTRAINT "AuditLog_pkey" PRIMARY KEY (id);


--
-- Name: Call Call_pkey; Type: CONSTRAINT; Schema: public; Owner: jaismacbook
--

ALTER TABLE ONLY public."Call"
    ADD CONSTRAINT "Call_pkey" PRIMARY KEY (id);


--
-- Name: ChatMessage ChatMessage_pkey; Type: CONSTRAINT; Schema: public; Owner: jaismacbook
--

ALTER TABLE ONLY public."ChatMessage"
    ADD CONSTRAINT "ChatMessage_pkey" PRIMARY KEY (id);


--
-- Name: ChatSession ChatSession_pkey; Type: CONSTRAINT; Schema: public; Owner: jaismacbook
--

ALTER TABLE ONLY public."ChatSession"
    ADD CONSTRAINT "ChatSession_pkey" PRIMARY KEY (id);


--
-- Name: Company Company_pkey; Type: CONSTRAINT; Schema: public; Owner: jaismacbook
--

ALTER TABLE ONLY public."Company"
    ADD CONSTRAINT "Company_pkey" PRIMARY KEY (id);


--
-- Name: Contact Contact_pkey; Type: CONSTRAINT; Schema: public; Owner: jaismacbook
--

ALTER TABLE ONLY public."Contact"
    ADD CONSTRAINT "Contact_pkey" PRIMARY KEY (id);


--
-- Name: DealActivity DealActivity_pkey; Type: CONSTRAINT; Schema: public; Owner: jaismacbook
--

ALTER TABLE ONLY public."DealActivity"
    ADD CONSTRAINT "DealActivity_pkey" PRIMARY KEY (id);


--
-- Name: DealAssignment DealAssignment_pkey; Type: CONSTRAINT; Schema: public; Owner: jaismacbook
--

ALTER TABLE ONLY public."DealAssignment"
    ADD CONSTRAINT "DealAssignment_pkey" PRIMARY KEY (id);


--
-- Name: DealNote DealNote_pkey; Type: CONSTRAINT; Schema: public; Owner: jaismacbook
--

ALTER TABLE ONLY public."DealNote"
    ADD CONSTRAINT "DealNote_pkey" PRIMARY KEY (id);


--
-- Name: DealSnapshot DealSnapshot_pkey; Type: CONSTRAINT; Schema: public; Owner: jaismacbook
--

ALTER TABLE ONLY public."DealSnapshot"
    ADD CONSTRAINT "DealSnapshot_pkey" PRIMARY KEY (id);


--
-- Name: Deal Deal_pkey; Type: CONSTRAINT; Schema: public; Owner: jaismacbook
--

ALTER TABLE ONLY public."Deal"
    ADD CONSTRAINT "Deal_pkey" PRIMARY KEY (id);


--
-- Name: EmailTemplate EmailTemplate_pkey; Type: CONSTRAINT; Schema: public; Owner: jaismacbook
--

ALTER TABLE ONLY public."EmailTemplate"
    ADD CONSTRAINT "EmailTemplate_pkey" PRIMARY KEY (id);


--
-- Name: Email Email_pkey; Type: CONSTRAINT; Schema: public; Owner: jaismacbook
--

ALTER TABLE ONLY public."Email"
    ADD CONSTRAINT "Email_pkey" PRIMARY KEY (id);


--
-- Name: Employee Employee_pkey; Type: CONSTRAINT; Schema: public; Owner: jaismacbook
--

ALTER TABLE ONLY public."Employee"
    ADD CONSTRAINT "Employee_pkey" PRIMARY KEY (id);


--
-- Name: Expense Expense_pkey; Type: CONSTRAINT; Schema: public; Owner: jaismacbook
--

ALTER TABLE ONLY public."Expense"
    ADD CONSTRAINT "Expense_pkey" PRIMARY KEY (id);


--
-- Name: FileUpload FileUpload_pkey; Type: CONSTRAINT; Schema: public; Owner: jaismacbook
--

ALTER TABLE ONLY public."FileUpload"
    ADD CONSTRAINT "FileUpload_pkey" PRIMARY KEY (id);


--
-- Name: FinanceExpense FinanceExpense_pkey; Type: CONSTRAINT; Schema: public; Owner: jaismacbook
--

ALTER TABLE ONLY public."FinanceExpense"
    ADD CONSTRAINT "FinanceExpense_pkey" PRIMARY KEY (id);


--
-- Name: ForecastSnapshot ForecastSnapshot_pkey; Type: CONSTRAINT; Schema: public; Owner: jaismacbook
--

ALTER TABLE ONLY public."ForecastSnapshot"
    ADD CONSTRAINT "ForecastSnapshot_pkey" PRIMARY KEY (id);


--
-- Name: InventorySnapshot InventorySnapshot_pkey; Type: CONSTRAINT; Schema: public; Owner: jaismacbook
--

ALTER TABLE ONLY public."InventorySnapshot"
    ADD CONSTRAINT "InventorySnapshot_pkey" PRIMARY KEY (id);


--
-- Name: Inventory Inventory_pkey; Type: CONSTRAINT; Schema: public; Owner: jaismacbook
--

ALTER TABLE ONLY public."Inventory"
    ADD CONSTRAINT "Inventory_pkey" PRIMARY KEY (id);


--
-- Name: InvoiceItem InvoiceItem_pkey; Type: CONSTRAINT; Schema: public; Owner: jaismacbook
--

ALTER TABLE ONLY public."InvoiceItem"
    ADD CONSTRAINT "InvoiceItem_pkey" PRIMARY KEY (id);


--
-- Name: Invoice Invoice_pkey; Type: CONSTRAINT; Schema: public; Owner: jaismacbook
--

ALTER TABLE ONLY public."Invoice"
    ADD CONSTRAINT "Invoice_pkey" PRIMARY KEY (id);


--
-- Name: LeadActivity LeadActivity_pkey; Type: CONSTRAINT; Schema: public; Owner: jaismacbook
--

ALTER TABLE ONLY public."LeadActivity"
    ADD CONSTRAINT "LeadActivity_pkey" PRIMARY KEY (id);


--
-- Name: LeadAssignment LeadAssignment_pkey; Type: CONSTRAINT; Schema: public; Owner: jaismacbook
--

ALTER TABLE ONLY public."LeadAssignment"
    ADD CONSTRAINT "LeadAssignment_pkey" PRIMARY KEY (id);


--
-- Name: LeadNote LeadNote_pkey; Type: CONSTRAINT; Schema: public; Owner: jaismacbook
--

ALTER TABLE ONLY public."LeadNote"
    ADD CONSTRAINT "LeadNote_pkey" PRIMARY KEY (id);


--
-- Name: LeadStatusHistory LeadStatusHistory_pkey; Type: CONSTRAINT; Schema: public; Owner: jaismacbook
--

ALTER TABLE ONLY public."LeadStatusHistory"
    ADD CONSTRAINT "LeadStatusHistory_pkey" PRIMARY KEY (id);


--
-- Name: LeadTag LeadTag_pkey; Type: CONSTRAINT; Schema: public; Owner: jaismacbook
--

ALTER TABLE ONLY public."LeadTag"
    ADD CONSTRAINT "LeadTag_pkey" PRIMARY KEY (id);


--
-- Name: Lead Lead_pkey; Type: CONSTRAINT; Schema: public; Owner: jaismacbook
--

ALTER TABLE ONLY public."Lead"
    ADD CONSTRAINT "Lead_pkey" PRIMARY KEY (id);


--
-- Name: LeaveRequest LeaveRequest_pkey; Type: CONSTRAINT; Schema: public; Owner: jaismacbook
--

ALTER TABLE ONLY public."LeaveRequest"
    ADD CONSTRAINT "LeaveRequest_pkey" PRIMARY KEY (id);


--
-- Name: MarketingSpend MarketingSpend_pkey; Type: CONSTRAINT; Schema: public; Owner: jaismacbook
--

ALTER TABLE ONLY public."MarketingSpend"
    ADD CONSTRAINT "MarketingSpend_pkey" PRIMARY KEY (id);


--
-- Name: Meeting Meeting_pkey; Type: CONSTRAINT; Schema: public; Owner: jaismacbook
--

ALTER TABLE ONLY public."Meeting"
    ADD CONSTRAINT "Meeting_pkey" PRIMARY KEY (id);


--
-- Name: OrganizationMembership OrganizationMembership_pkey; Type: CONSTRAINT; Schema: public; Owner: jaismacbook
--

ALTER TABLE ONLY public."OrganizationMembership"
    ADD CONSTRAINT "OrganizationMembership_pkey" PRIMARY KEY (id);


--
-- Name: Organization Organization_pkey; Type: CONSTRAINT; Schema: public; Owner: jaismacbook
--

ALTER TABLE ONLY public."Organization"
    ADD CONSTRAINT "Organization_pkey" PRIMARY KEY (id);


--
-- Name: Recommendation Recommendation_pkey; Type: CONSTRAINT; Schema: public; Owner: jaismacbook
--

ALTER TABLE ONLY public."Recommendation"
    ADD CONSTRAINT "Recommendation_pkey" PRIMARY KEY (id);


--
-- Name: RefreshToken RefreshToken_pkey; Type: CONSTRAINT; Schema: public; Owner: jaismacbook
--

ALTER TABLE ONLY public."RefreshToken"
    ADD CONSTRAINT "RefreshToken_pkey" PRIMARY KEY (id);


--
-- Name: Revenue Revenue_pkey; Type: CONSTRAINT; Schema: public; Owner: jaismacbook
--

ALTER TABLE ONLY public."Revenue"
    ADD CONSTRAINT "Revenue_pkey" PRIMARY KEY (id);


--
-- Name: Role Role_pkey; Type: CONSTRAINT; Schema: public; Owner: jaismacbook
--

ALTER TABLE ONLY public."Role"
    ADD CONSTRAINT "Role_pkey" PRIMARY KEY (id);


--
-- Name: SavedFilter SavedFilter_pkey; Type: CONSTRAINT; Schema: public; Owner: jaismacbook
--

ALTER TABLE ONLY public."SavedFilter"
    ADD CONSTRAINT "SavedFilter_pkey" PRIMARY KEY (id);


--
-- Name: Task Task_pkey; Type: CONSTRAINT; Schema: public; Owner: jaismacbook
--

ALTER TABLE ONLY public."Task"
    ADD CONSTRAINT "Task_pkey" PRIMARY KEY (id);


--
-- Name: User User_pkey; Type: CONSTRAINT; Schema: public; Owner: jaismacbook
--

ALTER TABLE ONLY public."User"
    ADD CONSTRAINT "User_pkey" PRIMARY KEY (id);


--
-- Name: WhatsAppConversation WhatsAppConversation_pkey; Type: CONSTRAINT; Schema: public; Owner: jaismacbook
--

ALTER TABLE ONLY public."WhatsAppConversation"
    ADD CONSTRAINT "WhatsAppConversation_pkey" PRIMARY KEY (id);


--
-- Name: WhatsAppMessage WhatsAppMessage_pkey; Type: CONSTRAINT; Schema: public; Owner: jaismacbook
--

ALTER TABLE ONLY public."WhatsAppMessage"
    ADD CONSTRAINT "WhatsAppMessage_pkey" PRIMARY KEY (id);


--
-- Name: _prisma_migrations _prisma_migrations_pkey; Type: CONSTRAINT; Schema: public; Owner: jaismacbook
--

ALTER TABLE ONLY public._prisma_migrations
    ADD CONSTRAINT _prisma_migrations_pkey PRIMARY KEY (id);


--
-- Name: Activity_entityType_entityId_idx; Type: INDEX; Schema: public; Owner: jaismacbook
--

CREATE INDEX "Activity_entityType_entityId_idx" ON public."Activity" USING btree ("entityType", "entityId");


--
-- Name: Activity_organizationId_idx; Type: INDEX; Schema: public; Owner: jaismacbook
--

CREATE INDEX "Activity_organizationId_idx" ON public."Activity" USING btree ("organizationId");


--
-- Name: Attendance_employeeId_idx; Type: INDEX; Schema: public; Owner: jaismacbook
--

CREATE INDEX "Attendance_employeeId_idx" ON public."Attendance" USING btree ("employeeId");


--
-- Name: AuditLog_organizationId_createdAt_idx; Type: INDEX; Schema: public; Owner: jaismacbook
--

CREATE INDEX "AuditLog_organizationId_createdAt_idx" ON public."AuditLog" USING btree ("organizationId", "createdAt");


--
-- Name: Call_contactId_idx; Type: INDEX; Schema: public; Owner: jaismacbook
--

CREATE INDEX "Call_contactId_idx" ON public."Call" USING btree ("contactId");


--
-- Name: Call_createdAt_idx; Type: INDEX; Schema: public; Owner: jaismacbook
--

CREATE INDEX "Call_createdAt_idx" ON public."Call" USING btree ("createdAt");


--
-- Name: Call_organizationId_idx; Type: INDEX; Schema: public; Owner: jaismacbook
--

CREATE INDEX "Call_organizationId_idx" ON public."Call" USING btree ("organizationId");


--
-- Name: ChatSession_organizationId_updatedAt_idx; Type: INDEX; Schema: public; Owner: jaismacbook
--

CREATE INDEX "ChatSession_organizationId_updatedAt_idx" ON public."ChatSession" USING btree ("organizationId", "updatedAt");


--
-- Name: Company_organizationId_idx; Type: INDEX; Schema: public; Owner: jaismacbook
--

CREATE INDEX "Company_organizationId_idx" ON public."Company" USING btree ("organizationId");


--
-- Name: Contact_companyId_idx; Type: INDEX; Schema: public; Owner: jaismacbook
--

CREATE INDEX "Contact_companyId_idx" ON public."Contact" USING btree ("companyId");


--
-- Name: Contact_email_organizationId_key; Type: INDEX; Schema: public; Owner: jaismacbook
--

CREATE UNIQUE INDEX "Contact_email_organizationId_key" ON public."Contact" USING btree (email, "organizationId");


--
-- Name: Contact_organizationId_idx; Type: INDEX; Schema: public; Owner: jaismacbook
--

CREATE INDEX "Contact_organizationId_idx" ON public."Contact" USING btree ("organizationId");


--
-- Name: DealAssignment_dealId_assignedAt_idx; Type: INDEX; Schema: public; Owner: jaismacbook
--

CREATE INDEX "DealAssignment_dealId_assignedAt_idx" ON public."DealAssignment" USING btree ("dealId", "assignedAt");


--
-- Name: DealNote_dealId_createdAt_idx; Type: INDEX; Schema: public; Owner: jaismacbook
--

CREATE INDEX "DealNote_dealId_createdAt_idx" ON public."DealNote" USING btree ("dealId", "createdAt");


--
-- Name: Deal_externalId_key; Type: INDEX; Schema: public; Owner: jaismacbook
--

CREATE UNIQUE INDEX "Deal_externalId_key" ON public."Deal" USING btree ("externalId");


--
-- Name: EmailTemplate_organizationId_idx; Type: INDEX; Schema: public; Owner: jaismacbook
--

CREATE INDEX "EmailTemplate_organizationId_idx" ON public."EmailTemplate" USING btree ("organizationId");


--
-- Name: Email_dealId_idx; Type: INDEX; Schema: public; Owner: jaismacbook
--

CREATE INDEX "Email_dealId_idx" ON public."Email" USING btree ("dealId");


--
-- Name: Email_leadId_idx; Type: INDEX; Schema: public; Owner: jaismacbook
--

CREATE INDEX "Email_leadId_idx" ON public."Email" USING btree ("leadId");


--
-- Name: Email_organizationId_idx; Type: INDEX; Schema: public; Owner: jaismacbook
--

CREATE INDEX "Email_organizationId_idx" ON public."Email" USING btree ("organizationId");


--
-- Name: Employee_organizationId_idx; Type: INDEX; Schema: public; Owner: jaismacbook
--

CREATE INDEX "Employee_organizationId_idx" ON public."Employee" USING btree ("organizationId");


--
-- Name: Employee_userId_key; Type: INDEX; Schema: public; Owner: jaismacbook
--

CREATE UNIQUE INDEX "Employee_userId_key" ON public."Employee" USING btree ("userId");


--
-- Name: Expense_externalId_key; Type: INDEX; Schema: public; Owner: jaismacbook
--

CREATE UNIQUE INDEX "Expense_externalId_key" ON public."Expense" USING btree ("externalId");


--
-- Name: Expense_organizationId_date_idx; Type: INDEX; Schema: public; Owner: jaismacbook
--

CREATE INDEX "Expense_organizationId_date_idx" ON public."Expense" USING btree ("organizationId", date);


--
-- Name: FileUpload_createdAt_idx; Type: INDEX; Schema: public; Owner: jaismacbook
--

CREATE INDEX "FileUpload_createdAt_idx" ON public."FileUpload" USING btree ("createdAt");


--
-- Name: FileUpload_organizationId_idx; Type: INDEX; Schema: public; Owner: jaismacbook
--

CREATE INDEX "FileUpload_organizationId_idx" ON public."FileUpload" USING btree ("organizationId");


--
-- Name: FileUpload_status_idx; Type: INDEX; Schema: public; Owner: jaismacbook
--

CREATE INDEX "FileUpload_status_idx" ON public."FileUpload" USING btree (status);


--
-- Name: FileUpload_uploadedById_idx; Type: INDEX; Schema: public; Owner: jaismacbook
--

CREATE INDEX "FileUpload_uploadedById_idx" ON public."FileUpload" USING btree ("uploadedById");


--
-- Name: FinanceExpense_organizationId_idx; Type: INDEX; Schema: public; Owner: jaismacbook
--

CREATE INDEX "FinanceExpense_organizationId_idx" ON public."FinanceExpense" USING btree ("organizationId");


--
-- Name: FinanceExpense_status_idx; Type: INDEX; Schema: public; Owner: jaismacbook
--

CREATE INDEX "FinanceExpense_status_idx" ON public."FinanceExpense" USING btree (status);


--
-- Name: FinanceExpense_submittedById_idx; Type: INDEX; Schema: public; Owner: jaismacbook
--

CREATE INDEX "FinanceExpense_submittedById_idx" ON public."FinanceExpense" USING btree ("submittedById");


--
-- Name: Inventory_externalId_key; Type: INDEX; Schema: public; Owner: jaismacbook
--

CREATE UNIQUE INDEX "Inventory_externalId_key" ON public."Inventory" USING btree ("externalId");


--
-- Name: Inventory_organizationId_createdAt_idx; Type: INDEX; Schema: public; Owner: jaismacbook
--

CREATE INDEX "Inventory_organizationId_createdAt_idx" ON public."Inventory" USING btree ("organizationId", "createdAt");


--
-- Name: InvoiceItem_invoiceId_idx; Type: INDEX; Schema: public; Owner: jaismacbook
--

CREATE INDEX "InvoiceItem_invoiceId_idx" ON public."InvoiceItem" USING btree ("invoiceId");


--
-- Name: Invoice_organizationId_idx; Type: INDEX; Schema: public; Owner: jaismacbook
--

CREATE INDEX "Invoice_organizationId_idx" ON public."Invoice" USING btree ("organizationId");


--
-- Name: LeadActivity_leadId_createdAt_idx; Type: INDEX; Schema: public; Owner: jaismacbook
--

CREATE INDEX "LeadActivity_leadId_createdAt_idx" ON public."LeadActivity" USING btree ("leadId", "createdAt");


--
-- Name: LeadActivity_type_idx; Type: INDEX; Schema: public; Owner: jaismacbook
--

CREATE INDEX "LeadActivity_type_idx" ON public."LeadActivity" USING btree (type);


--
-- Name: LeadAssignment_assignedToId_idx; Type: INDEX; Schema: public; Owner: jaismacbook
--

CREATE INDEX "LeadAssignment_assignedToId_idx" ON public."LeadAssignment" USING btree ("assignedToId");


--
-- Name: LeadAssignment_leadId_assignedAt_idx; Type: INDEX; Schema: public; Owner: jaismacbook
--

CREATE INDEX "LeadAssignment_leadId_assignedAt_idx" ON public."LeadAssignment" USING btree ("leadId", "assignedAt");


--
-- Name: LeadNote_leadId_createdAt_idx; Type: INDEX; Schema: public; Owner: jaismacbook
--

CREATE INDEX "LeadNote_leadId_createdAt_idx" ON public."LeadNote" USING btree ("leadId", "createdAt");


--
-- Name: LeadStatusHistory_leadId_changedAt_idx; Type: INDEX; Schema: public; Owner: jaismacbook
--

CREATE INDEX "LeadStatusHistory_leadId_changedAt_idx" ON public."LeadStatusHistory" USING btree ("leadId", "changedAt");


--
-- Name: LeadTag_label_idx; Type: INDEX; Schema: public; Owner: jaismacbook
--

CREATE INDEX "LeadTag_label_idx" ON public."LeadTag" USING btree (label);


--
-- Name: LeadTag_leadId_label_key; Type: INDEX; Schema: public; Owner: jaismacbook
--

CREATE UNIQUE INDEX "LeadTag_leadId_label_key" ON public."LeadTag" USING btree ("leadId", label);


--
-- Name: Lead_email_idx; Type: INDEX; Schema: public; Owner: jaismacbook
--

CREATE INDEX "Lead_email_idx" ON public."Lead" USING btree (email);


--
-- Name: Lead_organizationId_assignedToId_idx; Type: INDEX; Schema: public; Owner: jaismacbook
--

CREATE INDEX "Lead_organizationId_assignedToId_idx" ON public."Lead" USING btree ("organizationId", "assignedToId");


--
-- Name: Lead_organizationId_createdAt_idx; Type: INDEX; Schema: public; Owner: jaismacbook
--

CREATE INDEX "Lead_organizationId_createdAt_idx" ON public."Lead" USING btree ("organizationId", "createdAt");


--
-- Name: Lead_organizationId_status_idx; Type: INDEX; Schema: public; Owner: jaismacbook
--

CREATE INDEX "Lead_organizationId_status_idx" ON public."Lead" USING btree ("organizationId", status);


--
-- Name: Lead_phone_idx; Type: INDEX; Schema: public; Owner: jaismacbook
--

CREATE INDEX "Lead_phone_idx" ON public."Lead" USING btree (phone);


--
-- Name: LeaveRequest_employeeId_idx; Type: INDEX; Schema: public; Owner: jaismacbook
--

CREATE INDEX "LeaveRequest_employeeId_idx" ON public."LeaveRequest" USING btree ("employeeId");


--
-- Name: LeaveRequest_status_idx; Type: INDEX; Schema: public; Owner: jaismacbook
--

CREATE INDEX "LeaveRequest_status_idx" ON public."LeaveRequest" USING btree (status);


--
-- Name: MarketingSpend_externalId_key; Type: INDEX; Schema: public; Owner: jaismacbook
--

CREATE UNIQUE INDEX "MarketingSpend_externalId_key" ON public."MarketingSpend" USING btree ("externalId");


--
-- Name: MarketingSpend_organizationId_date_idx; Type: INDEX; Schema: public; Owner: jaismacbook
--

CREATE INDEX "MarketingSpend_organizationId_date_idx" ON public."MarketingSpend" USING btree ("organizationId", date);


--
-- Name: Meeting_contactId_idx; Type: INDEX; Schema: public; Owner: jaismacbook
--

CREATE INDEX "Meeting_contactId_idx" ON public."Meeting" USING btree ("contactId");


--
-- Name: Meeting_dealId_idx; Type: INDEX; Schema: public; Owner: jaismacbook
--

CREATE INDEX "Meeting_dealId_idx" ON public."Meeting" USING btree ("dealId");


--
-- Name: Meeting_leadId_idx; Type: INDEX; Schema: public; Owner: jaismacbook
--

CREATE INDEX "Meeting_leadId_idx" ON public."Meeting" USING btree ("leadId");


--
-- Name: Meeting_organizationId_idx; Type: INDEX; Schema: public; Owner: jaismacbook
--

CREATE INDEX "Meeting_organizationId_idx" ON public."Meeting" USING btree ("organizationId");


--
-- Name: Meeting_startTime_idx; Type: INDEX; Schema: public; Owner: jaismacbook
--

CREATE INDEX "Meeting_startTime_idx" ON public."Meeting" USING btree ("startTime");


--
-- Name: OrganizationMembership_organizationId_roleId_idx; Type: INDEX; Schema: public; Owner: jaismacbook
--

CREATE INDEX "OrganizationMembership_organizationId_roleId_idx" ON public."OrganizationMembership" USING btree ("organizationId", "roleId");


--
-- Name: OrganizationMembership_organizationId_userId_key; Type: INDEX; Schema: public; Owner: jaismacbook
--

CREATE UNIQUE INDEX "OrganizationMembership_organizationId_userId_key" ON public."OrganizationMembership" USING btree ("organizationId", "userId");


--
-- Name: OrganizationMembership_userId_idx; Type: INDEX; Schema: public; Owner: jaismacbook
--

CREATE INDEX "OrganizationMembership_userId_idx" ON public."OrganizationMembership" USING btree ("userId");


--
-- Name: Organization_slug_key; Type: INDEX; Schema: public; Owner: jaismacbook
--

CREATE UNIQUE INDEX "Organization_slug_key" ON public."Organization" USING btree (slug);


--
-- Name: RefreshToken_expiresAt_idx; Type: INDEX; Schema: public; Owner: jaismacbook
--

CREATE INDEX "RefreshToken_expiresAt_idx" ON public."RefreshToken" USING btree ("expiresAt");


--
-- Name: RefreshToken_tokenHash_key; Type: INDEX; Schema: public; Owner: jaismacbook
--

CREATE UNIQUE INDEX "RefreshToken_tokenHash_key" ON public."RefreshToken" USING btree ("tokenHash");


--
-- Name: RefreshToken_userId_organizationId_idx; Type: INDEX; Schema: public; Owner: jaismacbook
--

CREATE INDEX "RefreshToken_userId_organizationId_idx" ON public."RefreshToken" USING btree ("userId", "organizationId");


--
-- Name: Revenue_externalId_key; Type: INDEX; Schema: public; Owner: jaismacbook
--

CREATE UNIQUE INDEX "Revenue_externalId_key" ON public."Revenue" USING btree ("externalId");


--
-- Name: Revenue_organizationId_date_idx; Type: INDEX; Schema: public; Owner: jaismacbook
--

CREATE INDEX "Revenue_organizationId_date_idx" ON public."Revenue" USING btree ("organizationId", date);


--
-- Name: Role_name_key; Type: INDEX; Schema: public; Owner: jaismacbook
--

CREATE UNIQUE INDEX "Role_name_key" ON public."Role" USING btree (name);


--
-- Name: SavedFilter_organizationId_userId_idx; Type: INDEX; Schema: public; Owner: jaismacbook
--

CREATE INDEX "SavedFilter_organizationId_userId_idx" ON public."SavedFilter" USING btree ("organizationId", "userId");


--
-- Name: Task_assignedToId_idx; Type: INDEX; Schema: public; Owner: jaismacbook
--

CREATE INDEX "Task_assignedToId_idx" ON public."Task" USING btree ("assignedToId");


--
-- Name: Task_organizationId_idx; Type: INDEX; Schema: public; Owner: jaismacbook
--

CREATE INDEX "Task_organizationId_idx" ON public."Task" USING btree ("organizationId");


--
-- Name: Task_status_idx; Type: INDEX; Schema: public; Owner: jaismacbook
--

CREATE INDEX "Task_status_idx" ON public."Task" USING btree (status);


--
-- Name: User_email_key; Type: INDEX; Schema: public; Owner: jaismacbook
--

CREATE UNIQUE INDEX "User_email_key" ON public."User" USING btree (email);


--
-- Name: User_organizationId_idx; Type: INDEX; Schema: public; Owner: jaismacbook
--

CREATE INDEX "User_organizationId_idx" ON public."User" USING btree ("organizationId");


--
-- Name: WhatsAppConversation_contactId_idx; Type: INDEX; Schema: public; Owner: jaismacbook
--

CREATE INDEX "WhatsAppConversation_contactId_idx" ON public."WhatsAppConversation" USING btree ("contactId");


--
-- Name: WhatsAppConversation_dealId_idx; Type: INDEX; Schema: public; Owner: jaismacbook
--

CREATE INDEX "WhatsAppConversation_dealId_idx" ON public."WhatsAppConversation" USING btree ("dealId");


--
-- Name: WhatsAppConversation_leadId_idx; Type: INDEX; Schema: public; Owner: jaismacbook
--

CREATE INDEX "WhatsAppConversation_leadId_idx" ON public."WhatsAppConversation" USING btree ("leadId");


--
-- Name: WhatsAppConversation_metaPhoneNumberId_idx; Type: INDEX; Schema: public; Owner: jaismacbook
--

CREATE INDEX "WhatsAppConversation_metaPhoneNumberId_idx" ON public."WhatsAppConversation" USING btree ("metaPhoneNumberId");


--
-- Name: WhatsAppConversation_organizationId_idx; Type: INDEX; Schema: public; Owner: jaismacbook
--

CREATE INDEX "WhatsAppConversation_organizationId_idx" ON public."WhatsAppConversation" USING btree ("organizationId");


--
-- Name: WhatsAppConversation_phoneNumber_idx; Type: INDEX; Schema: public; Owner: jaismacbook
--

CREATE INDEX "WhatsAppConversation_phoneNumber_idx" ON public."WhatsAppConversation" USING btree ("phoneNumber");


--
-- Name: WhatsAppMessage_conversationId_idx; Type: INDEX; Schema: public; Owner: jaismacbook
--

CREATE INDEX "WhatsAppMessage_conversationId_idx" ON public."WhatsAppMessage" USING btree ("conversationId");


--
-- Name: Activity Activity_createdById_fkey; Type: FK CONSTRAINT; Schema: public; Owner: jaismacbook
--

ALTER TABLE ONLY public."Activity"
    ADD CONSTRAINT "Activity_createdById_fkey" FOREIGN KEY ("createdById") REFERENCES public."User"(id) ON UPDATE CASCADE ON DELETE SET NULL;


--
-- Name: Activity Activity_organizationId_fkey; Type: FK CONSTRAINT; Schema: public; Owner: jaismacbook
--

ALTER TABLE ONLY public."Activity"
    ADD CONSTRAINT "Activity_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES public."Organization"(id) ON UPDATE CASCADE ON DELETE CASCADE;


--
-- Name: Attendance Attendance_employeeId_fkey; Type: FK CONSTRAINT; Schema: public; Owner: jaismacbook
--

ALTER TABLE ONLY public."Attendance"
    ADD CONSTRAINT "Attendance_employeeId_fkey" FOREIGN KEY ("employeeId") REFERENCES public."Employee"(id) ON UPDATE CASCADE ON DELETE CASCADE;


--
-- Name: AuditLog AuditLog_organizationId_fkey; Type: FK CONSTRAINT; Schema: public; Owner: jaismacbook
--

ALTER TABLE ONLY public."AuditLog"
    ADD CONSTRAINT "AuditLog_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES public."Organization"(id) ON UPDATE CASCADE ON DELETE SET NULL;


--
-- Name: AuditLog AuditLog_userId_fkey; Type: FK CONSTRAINT; Schema: public; Owner: jaismacbook
--

ALTER TABLE ONLY public."AuditLog"
    ADD CONSTRAINT "AuditLog_userId_fkey" FOREIGN KEY ("userId") REFERENCES public."User"(id) ON UPDATE CASCADE ON DELETE SET NULL;


--
-- Name: Call Call_contactId_fkey; Type: FK CONSTRAINT; Schema: public; Owner: jaismacbook
--

ALTER TABLE ONLY public."Call"
    ADD CONSTRAINT "Call_contactId_fkey" FOREIGN KEY ("contactId") REFERENCES public."Contact"(id) ON UPDATE CASCADE ON DELETE CASCADE;


--
-- Name: Call Call_organizationId_fkey; Type: FK CONSTRAINT; Schema: public; Owner: jaismacbook
--

ALTER TABLE ONLY public."Call"
    ADD CONSTRAINT "Call_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES public."Organization"(id) ON UPDATE CASCADE ON DELETE CASCADE;


--
-- Name: ChatMessage ChatMessage_sessionId_fkey; Type: FK CONSTRAINT; Schema: public; Owner: jaismacbook
--

ALTER TABLE ONLY public."ChatMessage"
    ADD CONSTRAINT "ChatMessage_sessionId_fkey" FOREIGN KEY ("sessionId") REFERENCES public."ChatSession"(id) ON UPDATE CASCADE ON DELETE RESTRICT;


--
-- Name: ChatSession ChatSession_organizationId_fkey; Type: FK CONSTRAINT; Schema: public; Owner: jaismacbook
--

ALTER TABLE ONLY public."ChatSession"
    ADD CONSTRAINT "ChatSession_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES public."Organization"(id) ON UPDATE CASCADE ON DELETE SET NULL;


--
-- Name: ChatSession ChatSession_userId_fkey; Type: FK CONSTRAINT; Schema: public; Owner: jaismacbook
--

ALTER TABLE ONLY public."ChatSession"
    ADD CONSTRAINT "ChatSession_userId_fkey" FOREIGN KEY ("userId") REFERENCES public."User"(id) ON UPDATE CASCADE ON DELETE RESTRICT;


--
-- Name: Company Company_organizationId_fkey; Type: FK CONSTRAINT; Schema: public; Owner: jaismacbook
--

ALTER TABLE ONLY public."Company"
    ADD CONSTRAINT "Company_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES public."Organization"(id) ON UPDATE CASCADE ON DELETE CASCADE;


--
-- Name: Contact Contact_companyId_fkey; Type: FK CONSTRAINT; Schema: public; Owner: jaismacbook
--

ALTER TABLE ONLY public."Contact"
    ADD CONSTRAINT "Contact_companyId_fkey" FOREIGN KEY ("companyId") REFERENCES public."Company"(id) ON UPDATE CASCADE ON DELETE SET NULL;


--
-- Name: Contact Contact_organizationId_fkey; Type: FK CONSTRAINT; Schema: public; Owner: jaismacbook
--

ALTER TABLE ONLY public."Contact"
    ADD CONSTRAINT "Contact_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES public."Organization"(id) ON UPDATE CASCADE ON DELETE CASCADE;


--
-- Name: DealActivity DealActivity_dealId_fkey; Type: FK CONSTRAINT; Schema: public; Owner: jaismacbook
--

ALTER TABLE ONLY public."DealActivity"
    ADD CONSTRAINT "DealActivity_dealId_fkey" FOREIGN KEY ("dealId") REFERENCES public."Deal"(id) ON UPDATE CASCADE ON DELETE CASCADE;


--
-- Name: DealActivity DealActivity_organizationId_fkey; Type: FK CONSTRAINT; Schema: public; Owner: jaismacbook
--

ALTER TABLE ONLY public."DealActivity"
    ADD CONSTRAINT "DealActivity_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES public."Organization"(id) ON UPDATE CASCADE ON DELETE SET NULL;


--
-- Name: DealAssignment DealAssignment_assignedById_fkey; Type: FK CONSTRAINT; Schema: public; Owner: jaismacbook
--

ALTER TABLE ONLY public."DealAssignment"
    ADD CONSTRAINT "DealAssignment_assignedById_fkey" FOREIGN KEY ("assignedById") REFERENCES public."User"(id) ON UPDATE CASCADE ON DELETE SET NULL;


--
-- Name: DealAssignment DealAssignment_assignedToId_fkey; Type: FK CONSTRAINT; Schema: public; Owner: jaismacbook
--

ALTER TABLE ONLY public."DealAssignment"
    ADD CONSTRAINT "DealAssignment_assignedToId_fkey" FOREIGN KEY ("assignedToId") REFERENCES public."User"(id) ON UPDATE CASCADE ON DELETE RESTRICT;


--
-- Name: DealAssignment DealAssignment_dealId_fkey; Type: FK CONSTRAINT; Schema: public; Owner: jaismacbook
--

ALTER TABLE ONLY public."DealAssignment"
    ADD CONSTRAINT "DealAssignment_dealId_fkey" FOREIGN KEY ("dealId") REFERENCES public."Deal"(id) ON UPDATE CASCADE ON DELETE CASCADE;


--
-- Name: DealNote DealNote_createdById_fkey; Type: FK CONSTRAINT; Schema: public; Owner: jaismacbook
--

ALTER TABLE ONLY public."DealNote"
    ADD CONSTRAINT "DealNote_createdById_fkey" FOREIGN KEY ("createdById") REFERENCES public."User"(id) ON UPDATE CASCADE ON DELETE RESTRICT;


--
-- Name: DealNote DealNote_dealId_fkey; Type: FK CONSTRAINT; Schema: public; Owner: jaismacbook
--

ALTER TABLE ONLY public."DealNote"
    ADD CONSTRAINT "DealNote_dealId_fkey" FOREIGN KEY ("dealId") REFERENCES public."Deal"(id) ON UPDATE CASCADE ON DELETE CASCADE;


--
-- Name: DealSnapshot DealSnapshot_dealId_fkey; Type: FK CONSTRAINT; Schema: public; Owner: jaismacbook
--

ALTER TABLE ONLY public."DealSnapshot"
    ADD CONSTRAINT "DealSnapshot_dealId_fkey" FOREIGN KEY ("dealId") REFERENCES public."Deal"(id) ON UPDATE CASCADE ON DELETE RESTRICT;


--
-- Name: Deal Deal_assignedToId_fkey; Type: FK CONSTRAINT; Schema: public; Owner: jaismacbook
--

ALTER TABLE ONLY public."Deal"
    ADD CONSTRAINT "Deal_assignedToId_fkey" FOREIGN KEY ("assignedToId") REFERENCES public."User"(id) ON UPDATE CASCADE ON DELETE SET NULL;


--
-- Name: Deal Deal_companyId_fkey; Type: FK CONSTRAINT; Schema: public; Owner: jaismacbook
--

ALTER TABLE ONLY public."Deal"
    ADD CONSTRAINT "Deal_companyId_fkey" FOREIGN KEY ("companyId") REFERENCES public."Company"(id) ON UPDATE CASCADE ON DELETE SET NULL;


--
-- Name: Deal Deal_contactId_fkey; Type: FK CONSTRAINT; Schema: public; Owner: jaismacbook
--

ALTER TABLE ONLY public."Deal"
    ADD CONSTRAINT "Deal_contactId_fkey" FOREIGN KEY ("contactId") REFERENCES public."Contact"(id) ON UPDATE CASCADE ON DELETE SET NULL;


--
-- Name: Deal Deal_leadId_fkey; Type: FK CONSTRAINT; Schema: public; Owner: jaismacbook
--

ALTER TABLE ONLY public."Deal"
    ADD CONSTRAINT "Deal_leadId_fkey" FOREIGN KEY ("leadId") REFERENCES public."Lead"(id) ON UPDATE CASCADE ON DELETE SET NULL;


--
-- Name: Deal Deal_organizationId_fkey; Type: FK CONSTRAINT; Schema: public; Owner: jaismacbook
--

ALTER TABLE ONLY public."Deal"
    ADD CONSTRAINT "Deal_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES public."Organization"(id) ON UPDATE CASCADE ON DELETE SET NULL;


--
-- Name: EmailTemplate EmailTemplate_organizationId_fkey; Type: FK CONSTRAINT; Schema: public; Owner: jaismacbook
--

ALTER TABLE ONLY public."EmailTemplate"
    ADD CONSTRAINT "EmailTemplate_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES public."Organization"(id) ON UPDATE CASCADE ON DELETE RESTRICT;


--
-- Name: Email Email_contactId_fkey; Type: FK CONSTRAINT; Schema: public; Owner: jaismacbook
--

ALTER TABLE ONLY public."Email"
    ADD CONSTRAINT "Email_contactId_fkey" FOREIGN KEY ("contactId") REFERENCES public."Contact"(id) ON UPDATE CASCADE ON DELETE SET NULL;


--
-- Name: Email Email_dealId_fkey; Type: FK CONSTRAINT; Schema: public; Owner: jaismacbook
--

ALTER TABLE ONLY public."Email"
    ADD CONSTRAINT "Email_dealId_fkey" FOREIGN KEY ("dealId") REFERENCES public."Deal"(id) ON UPDATE CASCADE ON DELETE SET NULL;


--
-- Name: Email Email_leadId_fkey; Type: FK CONSTRAINT; Schema: public; Owner: jaismacbook
--

ALTER TABLE ONLY public."Email"
    ADD CONSTRAINT "Email_leadId_fkey" FOREIGN KEY ("leadId") REFERENCES public."Lead"(id) ON UPDATE CASCADE ON DELETE SET NULL;


--
-- Name: Email Email_organizationId_fkey; Type: FK CONSTRAINT; Schema: public; Owner: jaismacbook
--

ALTER TABLE ONLY public."Email"
    ADD CONSTRAINT "Email_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES public."Organization"(id) ON UPDATE CASCADE ON DELETE RESTRICT;


--
-- Name: Email Email_sentById_fkey; Type: FK CONSTRAINT; Schema: public; Owner: jaismacbook
--

ALTER TABLE ONLY public."Email"
    ADD CONSTRAINT "Email_sentById_fkey" FOREIGN KEY ("sentById") REFERENCES public."User"(id) ON UPDATE CASCADE ON DELETE SET NULL;


--
-- Name: Employee Employee_organizationId_fkey; Type: FK CONSTRAINT; Schema: public; Owner: jaismacbook
--

ALTER TABLE ONLY public."Employee"
    ADD CONSTRAINT "Employee_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES public."Organization"(id) ON UPDATE CASCADE ON DELETE CASCADE;


--
-- Name: Employee Employee_userId_fkey; Type: FK CONSTRAINT; Schema: public; Owner: jaismacbook
--

ALTER TABLE ONLY public."Employee"
    ADD CONSTRAINT "Employee_userId_fkey" FOREIGN KEY ("userId") REFERENCES public."User"(id) ON UPDATE CASCADE ON DELETE CASCADE;


--
-- Name: Expense Expense_organizationId_fkey; Type: FK CONSTRAINT; Schema: public; Owner: jaismacbook
--

ALTER TABLE ONLY public."Expense"
    ADD CONSTRAINT "Expense_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES public."Organization"(id) ON UPDATE CASCADE ON DELETE SET NULL;


--
-- Name: FileUpload FileUpload_organizationId_fkey; Type: FK CONSTRAINT; Schema: public; Owner: jaismacbook
--

ALTER TABLE ONLY public."FileUpload"
    ADD CONSTRAINT "FileUpload_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES public."Organization"(id) ON UPDATE CASCADE ON DELETE CASCADE;


--
-- Name: FileUpload FileUpload_uploadedById_fkey; Type: FK CONSTRAINT; Schema: public; Owner: jaismacbook
--

ALTER TABLE ONLY public."FileUpload"
    ADD CONSTRAINT "FileUpload_uploadedById_fkey" FOREIGN KEY ("uploadedById") REFERENCES public."User"(id) ON UPDATE CASCADE ON DELETE RESTRICT;


--
-- Name: FinanceExpense FinanceExpense_organizationId_fkey; Type: FK CONSTRAINT; Schema: public; Owner: jaismacbook
--

ALTER TABLE ONLY public."FinanceExpense"
    ADD CONSTRAINT "FinanceExpense_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES public."Organization"(id) ON UPDATE CASCADE ON DELETE CASCADE;


--
-- Name: FinanceExpense FinanceExpense_submittedById_fkey; Type: FK CONSTRAINT; Schema: public; Owner: jaismacbook
--

ALTER TABLE ONLY public."FinanceExpense"
    ADD CONSTRAINT "FinanceExpense_submittedById_fkey" FOREIGN KEY ("submittedById") REFERENCES public."User"(id) ON UPDATE CASCADE ON DELETE CASCADE;


--
-- Name: InventorySnapshot InventorySnapshot_inventoryId_fkey; Type: FK CONSTRAINT; Schema: public; Owner: jaismacbook
--

ALTER TABLE ONLY public."InventorySnapshot"
    ADD CONSTRAINT "InventorySnapshot_inventoryId_fkey" FOREIGN KEY ("inventoryId") REFERENCES public."Inventory"(id) ON UPDATE CASCADE ON DELETE RESTRICT;


--
-- Name: Inventory Inventory_organizationId_fkey; Type: FK CONSTRAINT; Schema: public; Owner: jaismacbook
--

ALTER TABLE ONLY public."Inventory"
    ADD CONSTRAINT "Inventory_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES public."Organization"(id) ON UPDATE CASCADE ON DELETE SET NULL;


--
-- Name: InvoiceItem InvoiceItem_invoiceId_fkey; Type: FK CONSTRAINT; Schema: public; Owner: jaismacbook
--

ALTER TABLE ONLY public."InvoiceItem"
    ADD CONSTRAINT "InvoiceItem_invoiceId_fkey" FOREIGN KEY ("invoiceId") REFERENCES public."Invoice"(id) ON UPDATE CASCADE ON DELETE CASCADE;


--
-- Name: Invoice Invoice_organizationId_fkey; Type: FK CONSTRAINT; Schema: public; Owner: jaismacbook
--

ALTER TABLE ONLY public."Invoice"
    ADD CONSTRAINT "Invoice_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES public."Organization"(id) ON UPDATE CASCADE ON DELETE CASCADE;


--
-- Name: LeadActivity LeadActivity_createdById_fkey; Type: FK CONSTRAINT; Schema: public; Owner: jaismacbook
--

ALTER TABLE ONLY public."LeadActivity"
    ADD CONSTRAINT "LeadActivity_createdById_fkey" FOREIGN KEY ("createdById") REFERENCES public."User"(id) ON UPDATE CASCADE ON DELETE SET NULL;


--
-- Name: LeadActivity LeadActivity_leadId_fkey; Type: FK CONSTRAINT; Schema: public; Owner: jaismacbook
--

ALTER TABLE ONLY public."LeadActivity"
    ADD CONSTRAINT "LeadActivity_leadId_fkey" FOREIGN KEY ("leadId") REFERENCES public."Lead"(id) ON UPDATE CASCADE ON DELETE CASCADE;


--
-- Name: LeadAssignment LeadAssignment_assignedById_fkey; Type: FK CONSTRAINT; Schema: public; Owner: jaismacbook
--

ALTER TABLE ONLY public."LeadAssignment"
    ADD CONSTRAINT "LeadAssignment_assignedById_fkey" FOREIGN KEY ("assignedById") REFERENCES public."User"(id) ON UPDATE CASCADE ON DELETE SET NULL;


--
-- Name: LeadAssignment LeadAssignment_assignedToId_fkey; Type: FK CONSTRAINT; Schema: public; Owner: jaismacbook
--

ALTER TABLE ONLY public."LeadAssignment"
    ADD CONSTRAINT "LeadAssignment_assignedToId_fkey" FOREIGN KEY ("assignedToId") REFERENCES public."User"(id) ON UPDATE CASCADE ON DELETE RESTRICT;


--
-- Name: LeadAssignment LeadAssignment_leadId_fkey; Type: FK CONSTRAINT; Schema: public; Owner: jaismacbook
--

ALTER TABLE ONLY public."LeadAssignment"
    ADD CONSTRAINT "LeadAssignment_leadId_fkey" FOREIGN KEY ("leadId") REFERENCES public."Lead"(id) ON UPDATE CASCADE ON DELETE CASCADE;


--
-- Name: LeadNote LeadNote_createdById_fkey; Type: FK CONSTRAINT; Schema: public; Owner: jaismacbook
--

ALTER TABLE ONLY public."LeadNote"
    ADD CONSTRAINT "LeadNote_createdById_fkey" FOREIGN KEY ("createdById") REFERENCES public."User"(id) ON UPDATE CASCADE ON DELETE RESTRICT;


--
-- Name: LeadNote LeadNote_leadId_fkey; Type: FK CONSTRAINT; Schema: public; Owner: jaismacbook
--

ALTER TABLE ONLY public."LeadNote"
    ADD CONSTRAINT "LeadNote_leadId_fkey" FOREIGN KEY ("leadId") REFERENCES public."Lead"(id) ON UPDATE CASCADE ON DELETE CASCADE;


--
-- Name: LeadStatusHistory LeadStatusHistory_leadId_fkey; Type: FK CONSTRAINT; Schema: public; Owner: jaismacbook
--

ALTER TABLE ONLY public."LeadStatusHistory"
    ADD CONSTRAINT "LeadStatusHistory_leadId_fkey" FOREIGN KEY ("leadId") REFERENCES public."Lead"(id) ON UPDATE CASCADE ON DELETE CASCADE;


--
-- Name: LeadTag LeadTag_leadId_fkey; Type: FK CONSTRAINT; Schema: public; Owner: jaismacbook
--

ALTER TABLE ONLY public."LeadTag"
    ADD CONSTRAINT "LeadTag_leadId_fkey" FOREIGN KEY ("leadId") REFERENCES public."Lead"(id) ON UPDATE CASCADE ON DELETE CASCADE;


--
-- Name: Lead Lead_assignedToId_fkey; Type: FK CONSTRAINT; Schema: public; Owner: jaismacbook
--

ALTER TABLE ONLY public."Lead"
    ADD CONSTRAINT "Lead_assignedToId_fkey" FOREIGN KEY ("assignedToId") REFERENCES public."User"(id) ON UPDATE CASCADE ON DELETE SET NULL;


--
-- Name: Lead Lead_organizationId_fkey; Type: FK CONSTRAINT; Schema: public; Owner: jaismacbook
--

ALTER TABLE ONLY public."Lead"
    ADD CONSTRAINT "Lead_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES public."Organization"(id) ON UPDATE CASCADE ON DELETE CASCADE;


--
-- Name: LeaveRequest LeaveRequest_employeeId_fkey; Type: FK CONSTRAINT; Schema: public; Owner: jaismacbook
--

ALTER TABLE ONLY public."LeaveRequest"
    ADD CONSTRAINT "LeaveRequest_employeeId_fkey" FOREIGN KEY ("employeeId") REFERENCES public."Employee"(id) ON UPDATE CASCADE ON DELETE CASCADE;


--
-- Name: MarketingSpend MarketingSpend_organizationId_fkey; Type: FK CONSTRAINT; Schema: public; Owner: jaismacbook
--

ALTER TABLE ONLY public."MarketingSpend"
    ADD CONSTRAINT "MarketingSpend_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES public."Organization"(id) ON UPDATE CASCADE ON DELETE SET NULL;


--
-- Name: Meeting Meeting_contactId_fkey; Type: FK CONSTRAINT; Schema: public; Owner: jaismacbook
--

ALTER TABLE ONLY public."Meeting"
    ADD CONSTRAINT "Meeting_contactId_fkey" FOREIGN KEY ("contactId") REFERENCES public."Contact"(id) ON UPDATE CASCADE ON DELETE SET NULL;


--
-- Name: Meeting Meeting_dealId_fkey; Type: FK CONSTRAINT; Schema: public; Owner: jaismacbook
--

ALTER TABLE ONLY public."Meeting"
    ADD CONSTRAINT "Meeting_dealId_fkey" FOREIGN KEY ("dealId") REFERENCES public."Deal"(id) ON UPDATE CASCADE ON DELETE SET NULL;


--
-- Name: Meeting Meeting_leadId_fkey; Type: FK CONSTRAINT; Schema: public; Owner: jaismacbook
--

ALTER TABLE ONLY public."Meeting"
    ADD CONSTRAINT "Meeting_leadId_fkey" FOREIGN KEY ("leadId") REFERENCES public."Lead"(id) ON UPDATE CASCADE ON DELETE SET NULL;


--
-- Name: Meeting Meeting_organizationId_fkey; Type: FK CONSTRAINT; Schema: public; Owner: jaismacbook
--

ALTER TABLE ONLY public."Meeting"
    ADD CONSTRAINT "Meeting_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES public."Organization"(id) ON UPDATE CASCADE ON DELETE CASCADE;


--
-- Name: OrganizationMembership OrganizationMembership_organizationId_fkey; Type: FK CONSTRAINT; Schema: public; Owner: jaismacbook
--

ALTER TABLE ONLY public."OrganizationMembership"
    ADD CONSTRAINT "OrganizationMembership_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES public."Organization"(id) ON UPDATE CASCADE ON DELETE CASCADE;


--
-- Name: OrganizationMembership OrganizationMembership_roleId_fkey; Type: FK CONSTRAINT; Schema: public; Owner: jaismacbook
--

ALTER TABLE ONLY public."OrganizationMembership"
    ADD CONSTRAINT "OrganizationMembership_roleId_fkey" FOREIGN KEY ("roleId") REFERENCES public."Role"(id) ON UPDATE CASCADE ON DELETE RESTRICT;


--
-- Name: OrganizationMembership OrganizationMembership_userId_fkey; Type: FK CONSTRAINT; Schema: public; Owner: jaismacbook
--

ALTER TABLE ONLY public."OrganizationMembership"
    ADD CONSTRAINT "OrganizationMembership_userId_fkey" FOREIGN KEY ("userId") REFERENCES public."User"(id) ON UPDATE CASCADE ON DELETE CASCADE;


--
-- Name: RefreshToken RefreshToken_organizationId_fkey; Type: FK CONSTRAINT; Schema: public; Owner: jaismacbook
--

ALTER TABLE ONLY public."RefreshToken"
    ADD CONSTRAINT "RefreshToken_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES public."Organization"(id) ON UPDATE CASCADE ON DELETE CASCADE;


--
-- Name: RefreshToken RefreshToken_userId_fkey; Type: FK CONSTRAINT; Schema: public; Owner: jaismacbook
--

ALTER TABLE ONLY public."RefreshToken"
    ADD CONSTRAINT "RefreshToken_userId_fkey" FOREIGN KEY ("userId") REFERENCES public."User"(id) ON UPDATE CASCADE ON DELETE CASCADE;


--
-- Name: Revenue Revenue_organizationId_fkey; Type: FK CONSTRAINT; Schema: public; Owner: jaismacbook
--

ALTER TABLE ONLY public."Revenue"
    ADD CONSTRAINT "Revenue_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES public."Organization"(id) ON UPDATE CASCADE ON DELETE SET NULL;


--
-- Name: SavedFilter SavedFilter_organizationId_fkey; Type: FK CONSTRAINT; Schema: public; Owner: jaismacbook
--

ALTER TABLE ONLY public."SavedFilter"
    ADD CONSTRAINT "SavedFilter_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES public."Organization"(id) ON UPDATE CASCADE ON DELETE CASCADE;


--
-- Name: SavedFilter SavedFilter_userId_fkey; Type: FK CONSTRAINT; Schema: public; Owner: jaismacbook
--

ALTER TABLE ONLY public."SavedFilter"
    ADD CONSTRAINT "SavedFilter_userId_fkey" FOREIGN KEY ("userId") REFERENCES public."User"(id) ON UPDATE CASCADE ON DELETE CASCADE;


--
-- Name: Task Task_assignedToId_fkey; Type: FK CONSTRAINT; Schema: public; Owner: jaismacbook
--

ALTER TABLE ONLY public."Task"
    ADD CONSTRAINT "Task_assignedToId_fkey" FOREIGN KEY ("assignedToId") REFERENCES public."User"(id) ON UPDATE CASCADE ON DELETE SET NULL;


--
-- Name: Task Task_dealId_fkey; Type: FK CONSTRAINT; Schema: public; Owner: jaismacbook
--

ALTER TABLE ONLY public."Task"
    ADD CONSTRAINT "Task_dealId_fkey" FOREIGN KEY ("dealId") REFERENCES public."Deal"(id) ON UPDATE CASCADE ON DELETE SET NULL;


--
-- Name: Task Task_leadId_fkey; Type: FK CONSTRAINT; Schema: public; Owner: jaismacbook
--

ALTER TABLE ONLY public."Task"
    ADD CONSTRAINT "Task_leadId_fkey" FOREIGN KEY ("leadId") REFERENCES public."Lead"(id) ON UPDATE CASCADE ON DELETE SET NULL;


--
-- Name: Task Task_organizationId_fkey; Type: FK CONSTRAINT; Schema: public; Owner: jaismacbook
--

ALTER TABLE ONLY public."Task"
    ADD CONSTRAINT "Task_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES public."Organization"(id) ON UPDATE CASCADE ON DELETE RESTRICT;


--
-- Name: User User_organizationId_fkey; Type: FK CONSTRAINT; Schema: public; Owner: jaismacbook
--

ALTER TABLE ONLY public."User"
    ADD CONSTRAINT "User_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES public."Organization"(id) ON UPDATE CASCADE ON DELETE SET NULL;


--
-- Name: User User_roleId_fkey; Type: FK CONSTRAINT; Schema: public; Owner: jaismacbook
--

ALTER TABLE ONLY public."User"
    ADD CONSTRAINT "User_roleId_fkey" FOREIGN KEY ("roleId") REFERENCES public."Role"(id) ON UPDATE CASCADE ON DELETE RESTRICT;


--
-- Name: WhatsAppConversation WhatsAppConversation_contactId_fkey; Type: FK CONSTRAINT; Schema: public; Owner: jaismacbook
--

ALTER TABLE ONLY public."WhatsAppConversation"
    ADD CONSTRAINT "WhatsAppConversation_contactId_fkey" FOREIGN KEY ("contactId") REFERENCES public."Contact"(id) ON UPDATE CASCADE ON DELETE SET NULL;


--
-- Name: WhatsAppConversation WhatsAppConversation_dealId_fkey; Type: FK CONSTRAINT; Schema: public; Owner: jaismacbook
--

ALTER TABLE ONLY public."WhatsAppConversation"
    ADD CONSTRAINT "WhatsAppConversation_dealId_fkey" FOREIGN KEY ("dealId") REFERENCES public."Deal"(id) ON UPDATE CASCADE ON DELETE SET NULL;


--
-- Name: WhatsAppConversation WhatsAppConversation_leadId_fkey; Type: FK CONSTRAINT; Schema: public; Owner: jaismacbook
--

ALTER TABLE ONLY public."WhatsAppConversation"
    ADD CONSTRAINT "WhatsAppConversation_leadId_fkey" FOREIGN KEY ("leadId") REFERENCES public."Lead"(id) ON UPDATE CASCADE ON DELETE SET NULL;


--
-- Name: WhatsAppConversation WhatsAppConversation_organizationId_fkey; Type: FK CONSTRAINT; Schema: public; Owner: jaismacbook
--

ALTER TABLE ONLY public."WhatsAppConversation"
    ADD CONSTRAINT "WhatsAppConversation_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES public."Organization"(id) ON UPDATE CASCADE ON DELETE CASCADE;


--
-- Name: WhatsAppMessage WhatsAppMessage_conversationId_fkey; Type: FK CONSTRAINT; Schema: public; Owner: jaismacbook
--

ALTER TABLE ONLY public."WhatsAppMessage"
    ADD CONSTRAINT "WhatsAppMessage_conversationId_fkey" FOREIGN KEY ("conversationId") REFERENCES public."WhatsAppConversation"(id) ON UPDATE CASCADE ON DELETE CASCADE;


--
-- Name: SCHEMA public; Type: ACL; Schema: -; Owner: jaismacbook
--

REVOKE USAGE ON SCHEMA public FROM PUBLIC;


--
-- PostgreSQL database dump complete
--

\unrestrict Iq7COdndxcJGrp0BfhqxtgtVZJeitfscRDArPmYw2pPyys5nq84iHKwJA3noOfe

