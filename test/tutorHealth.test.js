const test = require('node:test');
const assert = require('node:assert');
const T = require('../lib/tutorHealth');

const doc = {
  tutorId: 7, tutorName: 'A Tutor', email: 'a@x.com', subject: 'Maths', managerName: 'Dhiraj Kumar', profileImage: 'https://img/7.png',
  healthScoreByWindow: { '30d': 81.234 }, effectiveHealthFlagByWindow: { '30d': 'needs_attention' },
  studentRatingByWindow: { windows: { '30d': { score: 90, rawScore: 4.5, flag: 'healthy', dataPoints: 12 } } },
  deliveryQuality: { reviewScore: 3, flag: 'average', totalCompletedReviews: 2 },
  deliveryReviews: [
    { id: 'r1', reviewerName: 'R', status: 'completed', completedAt: '2026-12-03T08:00:00Z', rating: 3, ratingNotes: '**Positive:**\n- good', action: 'retraining', rubricScores: [{ evaluationArea: 'Concept', key: 'pentabUsage', score: 1, comment: 'barely used' }] },
    { id: 'r2', status: 'scheduled', scheduledFor: '2026-12-28T18:30:00Z' },
  ],
};

test('a Lighthouse tutor row keeps the photo, scores and flags', () => {
  const r = T.slim(doc);
  assert.equal(r.photo, 'https://img/7.png');
  assert.equal(r.score['30d'], 81.23);
  assert.equal(r.flag['30d'], 'needs_attention');
  assert.deepEqual(r.rating['30d'], { score: 90, raw: 4.5, flag: 'healthy', n: 12 });
  assert.equal(r.rating['2d'], null);
  assert.equal(r.delivery.reviews, 2);
});

test('a tutor record keeps reviewer notes, rubric and remarks, newest review first', () => {
  const d = T.detailFrom(doc, [{ content: 'Watch grade load', createdByName: 'T V', createdAt: '2026-04-09T06:28:32Z' }, { content: 'old', isActive: false }]);
  assert.equal(d.reviews.length, 2);
  assert.equal(d.reviews[0].id, 'r2');
  const done = d.reviews.find((x) => x.at);
  assert.match(done.notes, /Positive/);
  assert.equal(done.rubric[0].comment, 'barely used');
  assert.deepEqual(d.remarks, [{ text: 'Watch grade load', by: 'T V', at: '2026-04-09T06:28:32Z' }]);
});
