export const SDMS_CATEGORIES = [
  { id: 'nursery', label: 'Nursery', levels: ['BAB', 'MIDDLE', 'TOP'] },
  { id: 'lower_primary', label: 'Lower Primary', levels: ['P1', 'P2', 'P3'] },
  { id: 'upper_primary', label: 'Upper Primary', levels: ['P4', 'P5', 'P6'] },
  { id: 'olevel', label: 'O Level', levels: ['S1', 'S2', 'S3'] },
  {
    id: 'alevel',
    label: 'A Level',
    programs: [
      ['PCM', 'Physics - Chemistry - Mathematics'],
      ['PCB', 'Physics - Chemistry - Biology'],
      ['MCB', 'Mathematics - Chemistry - Biology'],
      ['MPC', 'Mathematics - Physics - Computer Science'],
      ['MPG', 'Mathematics - Physics - Geography'],
      ['MCE', 'Mathematics - Computer Science - Economics'],
      ['MEG', 'Mathematics - Economics - Geography'],
      ['HGL', 'History - Geography - Literature in English'],
      ['HLP', 'History - Literature in English - Psychology'],
      ['LFK', 'Literature in English - French - Kinyarwanda / Kiswahili'],
    ],
    levels: ['S4', 'S5', 'S6'],
  },
  {
    id: 'tvet',
    label: 'TVET',
    sectors: [
      ['ICT', 'ICT & Multimedia', [['SOD', 'Software Development'], ['CST', 'Computer Systems Technology'], ['CAP', 'Computer Applications'], ['NET', 'Networking'], ['MUL', 'Multimedia'], ['GD', 'Graphic Design / Graphic Art']]],
      ['CON', 'Construction & Building Services', [['MAS', 'Masonry'], ['PLB', 'Plumbing'], ['RC', 'Road Construction'], ['LS', 'Land Surveying'], ['PD', 'Painting and Decoration'], ['ID', 'Interior Design']]],
      ['ELE', 'Electrical & Energy', [['IE', 'Industrial Electricity'], ['ET', 'Electrical Technology'], ['ELC', 'Electronics'], ['SE', 'Solar Energy'], ['HYD', 'Hydropower'], ['RE', 'Renewable Energy']]],
      ['TEL', 'Electronics & Telecommunication', [['ES', 'Electronic Services'], ['TEL', 'Telecommunication'], ['ETL', 'Electronics and Telecommunication']]],
      ['AGR', 'Agriculture', [['AGR', 'Agriculture'], ['CP', 'Crop Production'], ['AH', 'Animal Health'], ['BK', 'Bee Keeping'], ['PF', 'Poultry Farming'], ['PP', 'Pig Production'], ['FF', 'Fish Farming'], ['RF', 'Ruminant Farming']]],
      ['FOOD', 'Food Processing', [['FPROC', 'Food Processing'], ['BAK', 'Baking'], ['FCP', 'Food Crop Processing'], ['FVP', 'Fruits and Vegetables Processing'], ['CCP', 'Cash Crop Processing']]],
      ['FOR', 'Forestry & Natural Resources', [['FOR', 'Forestry'], ['WT', 'Wood Technology'], ['WI', 'Water and Irrigation'], ['TNO', 'Tree Nursery Operations'], ['FLOW', 'Flower Production'], ['PG', 'Parks and Gardens']]],
      ['MAN', 'Manufacturing', [['WEL', 'Welding'], ['MT', 'Manufacturing Technology'], ['PT', 'Product Technology'], ['LT', 'Leather Technology']]],
      ['TRANS', 'Transport & Logistics', [['AT', 'Automobile Technology'], ['TL', 'Transport and Logistics']]],
      ['HOSP', 'Hospitality & Tourism', [['TOUR', 'Tourism'], ['CA', 'Culinary Arts'], ['FBEV', 'Food and Beverage']]],
      ['FASH', 'Fashion & Beauty', [['TAIL', 'Tailoring'], ['BA', 'Beauty and Aesthetics']]],
      ['ART', 'Arts & Sports', [['GA', 'Graphic Art'], ['CRA', 'Craft and Recreational Arts'], ['FOOT', 'Football']]],
      ['BUS', 'Business & Administration', [['BS', 'Business Services'], ['ADM', 'Administration']]],
    ],
    levels: ['L3', 'L4', 'L5'],
  },
  {
    id: 'ttc',
    label: 'TTC',
    programs: [
      ['ECLPE', 'Early Childhood and Lower Primary Education'],
      ['LE', 'Languages Education'],
      ['SME', 'Science and Mathematics Education'],
    ],
    levels: ['Y1', 'Y2', 'Y3'],
  },
];

export function getSelectedClasses(configuration) {
  return SDMS_CATEGORIES.flatMap((category) => {
    const selected = configuration?.categories?.[category.id];
    if (!Array.isArray(selected)) return [];
    if (category.id === 'alevel' || category.id === 'ttc') {
      return selected.flatMap((programCode) => {
        const program = category.programs.find(([code]) => code === programCode);
        return program ? category.levels.map((level) => ({
          categoryCode: category.id,
          categoryName: category.label,
          programCode,
          programName: program[1],
          levelCode: level,
          name: `${level}${programCode}`,
        })) : [];
      });
    }
    if (category.id === 'tvet') {
      return selected.flatMap((tradeKey) => {
        const [sectorCode, tradeCode] = String(tradeKey).split(':');
        const sector = category.sectors.find(([code]) => code === sectorCode);
        const trade = sector?.[2].find(([code]) => code === tradeCode);
        return sector && trade ? category.levels.map((level) => ({
          categoryCode: category.id,
          categoryName: category.label,
          programCode: tradeCode,
          programName: `${sector[1]} / ${trade[1]}`,
          levelCode: level,
          name: `${level}${tradeCode}`,
        })) : [];
      });
    }
    return selected.filter((level) => category.levels.includes(level)).map((level) => ({
      categoryCode: category.id,
      categoryName: category.label,
      programCode: null,
      programName: null,
      levelCode: level,
      name: level,
    }));
  });
}
