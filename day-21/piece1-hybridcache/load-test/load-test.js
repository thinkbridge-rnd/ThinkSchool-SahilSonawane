// Normal load: many reads of one popular quote.
import http from 'k6/http';
import { check } from 'k6';

const BASE_URL = __ENV.BASE_URL || 'http://localhost:5115';
const QUOTE_ID = __ENV.QUOTE_ID || '2002';

export const options = {
    scenarios: {
        hot_read: {
            executor: 'constant-arrival-rate',
            rate: 200,              // 200 requests...
            timeUnit: '1s',         // ...every second
            duration: __ENV.DURATION || '30s',
            preAllocatedVUs: 50,
            maxVUs: 200,
        },
    },
    summaryTrendStats: ['med', 'p(95)', 'p(99)', 'max'],
};

export default function () {
    const res = http.get(`${BASE_URL}/api/quotes/${QUOTE_ID}`);
    check(res, { 'status is 200': (r) => r.status === 200 });
}