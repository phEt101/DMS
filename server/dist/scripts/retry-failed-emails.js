import { retryFailedEmployeeRequestEmails } from '../src/features/email/email.service.js';
try {
    const processed = await retryFailedEmployeeRequestEmails();
    console.info(`Processed ${processed} failed email notification(s)`);
}
catch (error) {
    const reason = error instanceof Error ? error.name : 'UnknownError';
    console.error(`Email retry failed (${reason}); credentials and message details were omitted`);
    process.exitCode = 1;
}
//# sourceMappingURL=retry-failed-emails.js.map