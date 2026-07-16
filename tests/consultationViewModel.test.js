const test = require('node:test');
const assert = require('node:assert/strict');
const { normalizeConsultation } = require('../lib/consultationViewModel');

test('normalizeConsultation exposes patientInfo values at the top level', () => {
  const consultation = {
    id: 'c1',
    patientName: '张先生',
    patientInfo: {
      visualAcuity: '0.2',
      intraocularPressure: '16mmHg',
      oct: '正常'
    }
  };

  const normalized = normalizeConsultation(consultation);

  assert.equal(normalized.visualAcuity, '0.2');
  assert.equal(normalized.intraocularPressure, '16mmHg');
  assert.equal(normalized.oct, '正常');
});
