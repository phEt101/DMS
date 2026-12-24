import assert from 'node:assert/strict';
import test from 'node:test';
import { isInternalEmail, sendInternalEmail } from './email.service.js';
import { documentEmail } from './email.templates.js';
test('email recipients must use the exact internal domain', () => {
    assert.equal(isInternalEmail('person@boswell.co.th'), true);
    assert.equal(isInternalEmail(' PERSON@BOSWELL.CO.TH '), true);
    assert.equal(isInternalEmail('person@outside.example'), false);
    assert.equal(isInternalEmail('person@sub.boswell.co.th'), false);
    assert.equal(isInternalEmail('person@boswell.co.th.example'), false);
});
test('document email escapes user controlled HTML', () => {
    const message = documentEmail('rejected', {
        kind: 'leave', requestNo: '<script>bad</script>', submitterName: 'A&B',
        submittedAt: 'today', status: 'rejected', rejectionReason: '<img src=x>',
        appUrl: 'https://dms.boswell.co.th',
        approvalLinks: { approve: 'https://dms.boswell.co.th/#token-ok', reject: 'https://dms.boswell.co.th/#token-reject' },
    });
    assert.equal(message.html.includes('<script>'), false);
    assert.equal(message.html.includes('&lt;script&gt;'), true);
    assert.equal(message.html.includes('อนุมัติ'), true);
    assert.equal(message.html.includes('ปฏิเสธ'), true);
    assert.equal(message.text.includes('<script>bad</script>'), true);
});
test('all TO, CC, and BCC recipients are checked before SMTP', async () => {
    await assert.rejects(sendInternalEmail({
        to: ['person@boswell.co.th'], cc: ['outside@example.com'],
        subject: 'test', html: '<p>test</p>', text: 'test',
    }), /RECIPIENT_DOMAIN_REJECTED/);
    await assert.rejects(sendInternalEmail({
        to: ['person@boswell.co.th'], bcc: ['outside@example.com'],
        subject: 'test', html: '<p>test</p>', text: 'test',
    }), /RECIPIENT_DOMAIN_REJECTED/);
});
//# sourceMappingURL=email.test.js.map