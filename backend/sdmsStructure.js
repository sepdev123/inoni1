const categories = {
  nursery: { name: 'Nursery', levels: ['BAB', 'MIDDLE', 'TOP'] },
  lower_primary: { name: 'Lower Primary', levels: ['P1', 'P2', 'P3'] },
  upper_primary: { name: 'Upper Primary', levels: ['P4', 'P5', 'P6'] },
  olevel: { name: 'O Level', levels: ['S1', 'S2', 'S3'] },
  alevel: {
    name: 'A Level',
    levels: ['S4', 'S5', 'S6'],
    programs: {
      PCM: 'Physics - Chemistry - Mathematics',
      PCB: 'Physics - Chemistry - Biology',
      MCB: 'Mathematics - Chemistry - Biology',
      MPC: 'Mathematics - Physics - Computer Science',
      MPG: 'Mathematics - Physics - Geography',
      MCE: 'Mathematics - Computer Science - Economics',
      MEG: 'Mathematics - Economics - Geography',
      HGL: 'History - Geography - Literature in English',
      HLP: 'History - Literature in English - Psychology',
      LFK: 'Literature in English - French - Kinyarwanda / Kiswahili',
    },
  },
  tvet: {
    name: 'TVET',
    levels: ['L3', 'L4', 'L5'],
    programs: {
      'ICT:SOD': ['ICT & Multimedia', 'Software Development'],
      'ICT:CST': ['ICT & Multimedia', 'Computer Systems Technology'],
      'ICT:CAP': ['ICT & Multimedia', 'Computer Applications'],
      'ICT:NET': ['ICT & Multimedia', 'Networking'],
      'ICT:MUL': ['ICT & Multimedia', 'Multimedia'],
      'ICT:GD': ['ICT & Multimedia', 'Graphic Design / Graphic Art'],
      'CON:MAS': ['Construction & Building Services', 'Masonry'],
      'CON:PLB': ['Construction & Building Services', 'Plumbing'],
      'CON:RC': ['Construction & Building Services', 'Road Construction'],
      'CON:LS': ['Construction & Building Services', 'Land Surveying'],
      'CON:PD': ['Construction & Building Services', 'Painting and Decoration'],
      'CON:ID': ['Construction & Building Services', 'Interior Design'],
      'ELE:IE': ['Electrical & Energy', 'Industrial Electricity'],
      'ELE:ET': ['Electrical & Energy', 'Electrical Technology'],
      'ELE:ELC': ['Electrical & Energy', 'Electronics'],
      'ELE:SE': ['Electrical & Energy', 'Solar Energy'],
      'ELE:HYD': ['Electrical & Energy', 'Hydropower'],
      'ELE:RE': ['Electrical & Energy', 'Renewable Energy'],
      'TEL:ES': ['Electronics & Telecommunication', 'Electronic Services'],
      'TEL:TEL': ['Electronics & Telecommunication', 'Telecommunication'],
      'TEL:ETL': ['Electronics & Telecommunication', 'Electronics and Telecommunication'],
      'AGR:AGR': ['Agriculture', 'Agriculture'],
      'AGR:CP': ['Agriculture', 'Crop Production'],
      'AGR:AH': ['Agriculture', 'Animal Health'],
      'AGR:BK': ['Agriculture', 'Bee Keeping'],
      'AGR:PF': ['Agriculture', 'Poultry Farming'],
      'AGR:PP': ['Agriculture', 'Pig Production'],
      'AGR:FF': ['Agriculture', 'Fish Farming'],
      'AGR:RF': ['Agriculture', 'Ruminant Farming'],
      'FOOD:FPROC': ['Food Processing', 'Food Processing'],
      'FOOD:BAK': ['Food Processing', 'Baking'],
      'FOOD:FCP': ['Food Processing', 'Food Crop Processing'],
      'FOOD:FVP': ['Food Processing', 'Fruits and Vegetables Processing'],
      'FOOD:CCP': ['Food Processing', 'Cash Crop Processing'],
      'FOR:FOR': ['Forestry & Natural Resources', 'Forestry'],
      'FOR:WT': ['Forestry & Natural Resources', 'Wood Technology'],
      'FOR:WI': ['Forestry & Natural Resources', 'Water and Irrigation'],
      'FOR:TNO': ['Forestry & Natural Resources', 'Tree Nursery Operations'],
      'FOR:FLOW': ['Forestry & Natural Resources', 'Flower Production'],
      'FOR:PG': ['Forestry & Natural Resources', 'Parks and Gardens'],
      'MAN:WEL': ['Manufacturing', 'Welding'],
      'MAN:MT': ['Manufacturing', 'Manufacturing Technology'],
      'MAN:PT': ['Manufacturing', 'Product Technology'],
      'MAN:LT': ['Manufacturing', 'Leather Technology'],
      'TRANS:AT': ['Transport & Logistics', 'Automobile Technology'],
      'TRANS:TL': ['Transport & Logistics', 'Transport and Logistics'],
      'HOSP:TOUR': ['Hospitality & Tourism', 'Tourism'],
      'HOSP:CA': ['Hospitality & Tourism', 'Culinary Arts'],
      'HOSP:FBEV': ['Hospitality & Tourism', 'Food and Beverage'],
      'FASH:TAIL': ['Fashion & Beauty', 'Tailoring'],
      'FASH:BA': ['Fashion & Beauty', 'Beauty and Aesthetics'],
      'ART:GA': ['Arts & Sports', 'Graphic Art'],
      'ART:CRA': ['Arts & Sports', 'Craft and Recreational Arts'],
      'ART:FOOT': ['Arts & Sports', 'Football'],
      'BUS:BS': ['Business & Administration', 'Business Services'],
      'BUS:ADM': ['Business & Administration', 'Administration'],
    },
  },
  ttc: {
    name: 'TTC',
    levels: ['Y1', 'Y2', 'Y3'],
    programs: {
      ECLPE: 'Early Childhood and Lower Primary Education',
      LE: 'Languages Education',
      SME: 'Science and Mathematics Education',
    },
  },
};

function normalizeSdmsConfiguration(raw, schoolType) {
  let value = raw;
  if (typeof value === 'string') {
    try { value = JSON.parse(value); } catch { return { error: 'School structure data is invalid.' }; }
  }
  if (!value || typeof value !== 'object' || Array.isArray(value)) return { error: 'School structure data is required.' };
  if (!['private', 'public', 'hybrid'].includes(schoolType) || value.schoolType !== schoolType) return { error: 'Choose a valid school type.' };
  if (!value.enabledCategories || !value.categories) return { error: 'Choose Yes or No for each school category.' };

  const normalized = { schoolType, enabledCategories: {}, categories: {} };
  for (const [code, category] of Object.entries(categories)) {
    const enabled = value.enabledCategories[code];
    const selected = value.categories[code];
    if (typeof enabled !== 'boolean' || !Array.isArray(selected)) return { error: `Complete the ${category.name} selection.` };
    const allowed = category.programs ? Object.keys(category.programs) : category.levels;
    if (selected.some((item) => typeof item !== 'string' || !allowed.includes(item))
      || new Set(selected).size !== selected.length
      || (enabled && !selected.length) || (!enabled && selected.length)) {
      return { error: `The ${category.name} selection is invalid.` };
    }
    normalized.enabledCategories[code] = enabled;
    normalized.categories[code] = selected;
  }
  if (Object.keys(value.enabledCategories).some((code) => !Object.hasOwn(categories, code))
    || Object.keys(value.categories).some((code) => !Object.hasOwn(categories, code))) {
    return { error: 'The school structure contains an unsupported category.' };
  }
  return { configuration: normalized };
}

function buildSdmsClasses(configuration) {
  return Object.entries(configuration.categories).flatMap(([categoryCode, selected]) => {
    const category = categories[categoryCode];
    if (!configuration.enabledCategories[categoryCode]) return [];
    return selected.flatMap((programCode) => {
      const program = category.programs?.[programCode];
      const programName = Array.isArray(program) ? `${program[0]} / ${program[1]}` : program || null;
      const classCode = categoryCode === 'tvet' ? programCode.split(':')[1] : programCode;
      return (category.programs ? category.levels : [programCode]).map((levelCode) => {
        const baseClass = category.programs ? `${levelCode}${classCode}` : levelCode;
        return {
          categoryCode,
          categoryName: category.name,
          programCode: category.programs ? classCode : null,
          programName,
          levelCode: category.programs ? levelCode : programCode,
          className: baseClass,
          baseClass,
        };
      });
    });
  });
}

module.exports = { buildSdmsClasses, normalizeSdmsConfiguration };
