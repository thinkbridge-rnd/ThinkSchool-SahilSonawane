// Stampede: 100 users ask for the same uncached quote at the same moment.
import http from 'k6/http';
import { check } from 'k6';

export const options = {
    scenarios: {
        stampede: {
            executor: 'per-vu-iterations',
            vus: 100,        // 100 users...
            iterations: 1,   // ...one request each, all at once
        },
    },
    summaryTrendStats: ['med', 'p(95)', 'p(99)', 'max'],
};

export default function () {
    const res = http.get('http://localhost:5115/api/quotes/2002');
    check(res, { 'status is 200': (r) => r.status === 200 });
}