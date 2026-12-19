// Day 12 Task 2: same load against the EF and the Dapper version of the read model.
// EF:     k6 run -e ENDPOINT=details        profiling\k6-details.js
// Dapper: k6 run -e ENDPOINT=details-dapper profiling\k6-details.js
import http from 'k6/http';
import { check } from 'k6';

const BASE_URL = __ENV.BASE_URL || 'http://localhost:5115';
const ENDPOINT = __ENV.ENDPOINT || 'details';

export const options = {
    // 10 virtual users, each sending requests back to back for 30 seconds.
    vus: 10,
    duration: '30s',
    // Show p50 (med), p95 and p99 in the summary.
    summaryTrendStats: ['min', 'med', 'avg', 'p(95)', 'p(99)', 'max'],
};

export default function () {
    // Collection 1 has 50 quotes (the maximum), so every call does the full work.
    const res = http.get(`${BASE_URL}/api/collections/1/${ENDPOINT}`);

    check(res, {
        'status is 200': (r) => r.status === 200,
    });
}
