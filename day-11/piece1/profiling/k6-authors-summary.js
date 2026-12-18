// Day 11 Task 1: baseline load test for the deliberately slow endpoint.
// Run:  k6 run profiling\k6-authors-summary.js
// Change the target with: k6 run -e BASE_URL=http://localhost:5115 profiling\k6-authors-summary.js
import http from 'k6/http';
import { check } from 'k6';

const BASE_URL = __ENV.BASE_URL || 'http://localhost:5115';

export const options = {
    scenarios: {
        baseline: {
            // 4 virtual users share 20 requests in total: each user sends its
            // next request as soon as the previous one returns.
            executor: 'shared-iterations',
            vus: 4,
            iterations: 20,
            maxDuration: '20m',
        },
    },
    // Show p50 (med), p95 and p99 in the summary, not only avg and p90/p95.
    summaryTrendStats: ['min', 'med', 'avg', 'p(95)', 'p(99)', 'max'],
};

export default function () {
    // One request can take tens of seconds; the default timeout (60 s) is too short.
    const res = http.get(`${BASE_URL}/api/authors/summary`, { timeout: '300s' });

    check(res, {
        'status is 200': (r) => r.status === 200,
    });
}
