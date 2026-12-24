import { sendTestEmail, verifySmtp, isInternalEmail } from '../src/features/email/email.service.js';
const [, , recipient, confirmation] = process.argv;
if (confirmation !== '--send' || !recipient || !isInternalEmail(recipient)) {
    console.error('Usage: npm run email:test -- <employee@boswell.co.th> --send');
    process.exitCode = 1;
}
else {
    try {
        await verifySmtp();
        console.info('SMTP connection verified');
        await sendTestEmail(recipient);
        console.info('Test email sent to the internal recipient');
    }
    catch (error) {
        const reason = error instanceof Error ? error.name : 'UnknownError';
        console.error(`SMTP test failed (${reason}); credentials and message details were omitted`);
        process.exitCode = 1;
    }
}
//# sourceMappingURL=test-email.js.map