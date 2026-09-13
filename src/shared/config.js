"use strict";
var _a, _b, _c, _d, _e, _f, _g, _h, _j, _k, _l, _m, _o, _p, _q, _r, _s;
Object.defineProperty(exports, "__esModule", { value: true });
exports.config = void 0;
var NODE_ENV = (_a = process.env.NODE_ENV) !== null && _a !== void 0 ? _a : "development";
function parseFrontendUrls() {
    var _a, _b;
    var fromList = process.env.FRONTEND_URLS;
    var fromSingle = process.env.FRONTEND_URL;
    var raw = (_b = (_a = (fromList && fromList.trim().length > 0 ? fromList : undefined)) !== null && _a !== void 0 ? _a : (fromSingle && fromSingle.trim().length > 0 ? fromSingle : undefined)) !== null && _b !== void 0 ? _b : (NODE_ENV === "production" ? "" : "http://localhost:3000");
    return raw
        .split(/[,\n]/) // split by comma or newline
        .map(function (s) { return s.trim(); })
        .filter(function (s) { return s.length > 0; });
}
var FRONTEND_URLS = parseFrontendUrls();
var FRONTEND_URL = (_b = FRONTEND_URLS[0]) !== null && _b !== void 0 ? _b : "";
exports.config = {
    env: NODE_ENV,
    port: Number((_c = process.env.PORT) !== null && _c !== void 0 ? _c : 4000),
    databaseUrl: (_d = process.env.DATABASE_URL) !== null && _d !== void 0 ? _d : "",
    jwtSecret: (_e = process.env.JWT_SECRET) !== null && _e !== void 0 ? _e : "dev-secret",
    webhookSecret: (_f = process.env.WEBHOOK_SECRET) !== null && _f !== void 0 ? _f : "dev-webhook-secret",
    frontendUrl: FRONTEND_URL,
    frontendUrls: FRONTEND_URLS,
    payments: {
        recoveryEnabled: process.env.ENABLE_PAYMENT_RECOVERY !== "false",
        reconciliationEnabled: process.env.ENABLE_RECONCILIATION !== "false",
        analyticsEnabled: process.env.ENABLE_ANALYTICS !== "false",
        expiryMs: Number((_g = process.env.PAYMENT_EXPIRY_MINUTES) !== null && _g !== void 0 ? _g : 30) * 60000,
        reconciliationIntervalMinutes: Number((_h = process.env.PAYMENT_RECONCILIATION_INTERVAL_MINUTES) !== null && _h !== void 0 ? _h : 5),
        pendingAlertMinutes: Number((_j = process.env.PAYMENT_PENDING_ALERT_MINUTES) !== null && _j !== void 0 ? _j : 30),
        maxAttempts: Number((_k = process.env.PAYMENT_MAX_ATTEMPTS) !== null && _k !== void 0 ? _k : 3),
        rateLimitWindowMs: Number((_l = process.env.PAYMENT_RATE_LIMIT_WINDOW_SECONDS) !== null && _l !== void 0 ? _l : 60) * 1000,
        rateLimitMax: Number((_m = process.env.PAYMENT_RATE_LIMIT_MAX) !== null && _m !== void 0 ? _m : 20),
    },
    aws: {
        region: (_o = process.env.AWS_REGION) !== null && _o !== void 0 ? _o : "ap-south-1",
        accessKeyId: (_p = process.env.AWS_ACCESS_KEY_ID) !== null && _p !== void 0 ? _p : "",
        secretAccessKey: (_q = process.env.AWS_SECRET_ACCESS_KEY) !== null && _q !== void 0 ? _q : "",
        s3Bucket: (_r = process.env.AWS_S3_BUCKET) !== null && _r !== void 0 ? _r : "zyoris",
    },
    integrations: {
        ninetyNineAcres: {
            defaultOrgId: (_s = process.env.NINETYNINEACRES_DEFAULT_ORG_ID) !== null && _s !== void 0 ? _s : "",
        }
    }
};
