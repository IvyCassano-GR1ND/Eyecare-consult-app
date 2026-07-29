function normalizeConsultation(consultation) {
  const patientInfo = consultation.patientInfo || {};
  const getLegacyValue = (value) => (typeof value === 'string' ? value : '');
  const normalizeEye = (value, fallbackText) => {
    if (value && typeof value === 'object') {
      return {
        L: String(value.L || ''),
        R: String(value.R || '')
      };
    }
    if (typeof value === 'string' && value && !value.includes('/')) {
      return {
        L: value,
        R: ''
      };
    }
    if (typeof value === 'string' && value.includes('/')) {
      const parts = value.split('/');
      return {
        L: String(parts[0] || '').replace(/^L:\s*/i, '').trim(),
        R: String(parts[1] || '').replace(/^R:\s*/i, '').trim()
      };
    }
    return {
      L: '',
      R: ''
    };
  };

  const visualAcuityEye = normalizeEye(patientInfo.visualAcuity, consultation.visualAcuity);
  const intraocularPressureEye = normalizeEye(patientInfo.intraocularPressure, consultation.intraocularPressure);
  const visualFieldEye = normalizeEye(patientInfo.visualField, consultation.visualField);
  const axialLengthEye = normalizeEye(patientInfo.axialLength, consultation.axialLength);
  const slitLampEye = normalizeEye(patientInfo.slitLamp, consultation.slitLamp);
  const fundusExamEye = normalizeEye(patientInfo.fundusExam, consultation.fundusExam);

  const octReport = patientInfo.octReport || {
    name: consultation.oct || getLegacyValue(patientInfo.oct) || '',
    originalDataUrl: '',
    previewDataUrl: ''
  };

  const ultrasoundReport = patientInfo.ultrasoundReport || {
    name: consultation.ultrasound || getLegacyValue(patientInfo.ultrasound) || '',
    originalDataUrl: '',
    previewDataUrl: ''
  };

  const toText = (eye) => {
    if (!eye.L && !eye.R) return '';
    return `L:${eye.L || '未填'} / R:${eye.R || '未填'}`;
  };

  return {
    ...consultation,
    patientInfo: {
      ...patientInfo,
      visualAcuity: visualAcuityEye,
      intraocularPressure: intraocularPressureEye,
      visualField: visualFieldEye,
      axialLength: axialLengthEye,
      slitLamp: slitLampEye,
      fundusExam: fundusExamEye,
      octReport,
      ultrasoundReport
    },
    visualAcuity: consultation.visualAcuity || getLegacyValue(patientInfo.visualAcuity) || toText(visualAcuityEye),
    intraocularPressure: consultation.intraocularPressure || getLegacyValue(patientInfo.intraocularPressure) || toText(intraocularPressureEye),
    visualField: consultation.visualField || getLegacyValue(patientInfo.visualField) || toText(visualFieldEye),
    axialLength: consultation.axialLength || getLegacyValue(patientInfo.axialLength) || toText(axialLengthEye),
    slitLamp: consultation.slitLamp || getLegacyValue(patientInfo.slitLamp) || toText(slitLampEye),
    fundusExam: consultation.fundusExam || getLegacyValue(patientInfo.fundusExam) || toText(fundusExamEye),
    oct: consultation.oct || getLegacyValue(patientInfo.oct) || octReport.name || '',
    ultrasound: consultation.ultrasound || getLegacyValue(patientInfo.ultrasound) || ultrasoundReport.name || '',
    additionalNote: consultation.additionalNote || patientInfo.additionalNote || ''
  };
}

module.exports = {
  normalizeConsultation
};
