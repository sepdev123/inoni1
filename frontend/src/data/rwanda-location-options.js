import rwandaLocations from './rwanda-locations.json';

export const rwandaLocationOptions = [
    ...rwandaLocations.provinces.map((province_name) => ({ province_name, province_code: province_name })),
    ...rwandaLocations.districts.map(({ name: district_name, province: province_name }) => ({
        province_name, province_code: province_name, district_name, district_code: district_name,
    })),
    ...rwandaLocations.sectors.map(({ name: sector_name, district: district_name, province: province_name }) => ({
        province_name, province_code: province_name, district_name, district_code: district_name,
        sector_name, sector_code: sector_name,
    })),
];
