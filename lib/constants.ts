export const DOMAINS = [
  "Clinical Research",
  "Pharmacovigilance / Drug Safety",
  "Clinical Data Management & Biostatistics",
  "Regulatory Affairs",
  "Medical Writing & Medical Affairs",
  "Clinical Trial Documentation (eTMF)",
  "Medical Coding & RCM",
  "Pharma Production",
  "Quality Assurance",
  "Quality Control",
  "R&D / Formulation / Analytical",
  "Supply Chain / Packaging / Warehouse",
  "Hospital & Clinical",
  "Diagnostics",
  "Medical Devices",
  "Healthcare IT",
  "Commercial (MR, Sales, Marketing)",
  "Biotech Research",
] as const;

export const EDUCATION = [
  "B.Pharm",
  "M.Pharm",
  "Pharm.D",
  "B.Sc",
  "M.Sc",
  "B.Tech/M.Tech Biotech",
  "MBBS",
  "BDS",
  "BAMS/BHMS",
  "Other",
] as const;

export const EXPERIENCE = ["Fresher", "0-1", "1-3", "3-5", "5-10", "10+"] as const;
export const JOB_TYPES = ["Full-time", "Walk-in", "Internship", "Contract", "Work from home"] as const;
export const COMPANY_TYPES = [
  "CRO",
  "Pharma Manufacturing",
  "Biotech",
  "Hospital",
  "Diagnostics",
  "Medical Device",
  "GCC",
  "Healthcare IT/RCM",
] as const;
export const LOCATIONS = [
  "Hyderabad",
  "Bengaluru",
  "Pune",
  "Mumbai",
  "Chennai",
  "Delhi NCR",
  "Ahmedabad",
  "Vizag",
  "Remote",
] as const;

export const ROLE_CATEGORIES: Record<string, string[]> = {
  "Clinical Research": ["Clinical Research Associate (CRA)", "Clinical Research Coordinator (CRC)", "Clinical Trial Assistant"],
  "Pharmacovigilance / Drug Safety": ["Drug Safety Associate", "Pharmacovigilance Scientist", "Safety Case Processor"],
  "Clinical Data Management & Biostatistics": ["Clinical Data Associate", "Clinical Data Manager", "Biostatistician"],
  "Regulatory Affairs": ["Regulatory Affairs Associate", "Regulatory Affairs Manager", "Regulatory Publishing Specialist"],
  "Medical Writing & Medical Affairs": ["Medical Writer", "Medical Science Liaison", "Medical Information Associate"],
  "Clinical Trial Documentation (eTMF)": ["TMF Associate", "eTMF Specialist", "Clinical Documentation Associate"],
  "Medical Coding & RCM": ["Medical Coder", "Medical Billing Associate", "RCM Analyst"],
  "Pharma Production": ["Production Officer", "Manufacturing Associate", "Production Manager"],
  "Quality Assurance": ["QA Associate", "Quality Assurance Officer", "Validation Specialist"],
  "Quality Control": ["QC Analyst", "Microbiology Analyst", "Quality Control Officer"],
  "R&D / Formulation / Analytical": ["Formulation Scientist", "Analytical Chemist", "Research Associate"],
  "Supply Chain / Packaging / Warehouse": ["Supply Chain Associate", "Packaging Officer", "Warehouse Executive"],
  "Hospital & Clinical": ["Hospital Pharmacist", "Nurse", "Lab Technician"],
  Diagnostics: ["Medical Laboratory Technologist", "Diagnostic Sales Executive", "Pathology Technician"],
  "Medical Devices": ["Biomedical Engineer", "Clinical Specialist", "Quality Engineer"],
  "Healthcare IT": ["Healthcare Business Analyst", "Clinical Systems Analyst", "Health Informatics Associate"],
  "Commercial (MR, Sales, Marketing)": ["Medical Representative", "Product Executive", "Pharma Sales Manager"],
  "Biotech Research": ["Research Associate", "Bioprocess Associate", "Molecular Biologist"],
};

export const COMPANY_TYPE_OPTIONS = [...COMPANY_TYPES];
