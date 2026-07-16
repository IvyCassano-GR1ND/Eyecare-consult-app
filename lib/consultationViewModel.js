function normalizeConsultation(consultation) {
  const patientInfo = consultation.patientInfo || {};
  return {
    ...consultation,
    visualAcuity: consultation.visualAcuity || patientInfo.visualAcuity || '',
    intraocularPressure: consultation.intraocularPressure || patientInfo.intraocularPressure || '',
    visualField: consultation.visualField || patientInfo.visualField || '',
    axialLength: consultation.axialLength || patientInfo.axialLength || '',
    slitLamp: consultation.slitLamp || patientInfo.slitLamp || '',
    fundusExam: consultation.fundusExam || patientInfo.fundusExam || '',
    oct: consultation.oct || patientInfo.oct || '',
    ultrasound: consultation.ultrasound || patientInfo.ultrasound || '',
    additionalNote: consultation.additionalNote || patientInfo.additionalNote || ''
  };
}

module.exports = {
  normalizeConsultation
};
