// Approximate Chennai area centres for GPS -> area resolution. Labelled approximate:
// each point is a rough centre of the neighbourhood, not a survey boundary. nearestArea
// snaps a GPS fix to the closest centre within 4 km; beyond that it is "outside Chennai".

export function haversine(lat1, lng1, lat2, lng2) {
  const R = 6371000;
  const rad = (d) => (d * Math.PI) / 180;
  const dLat = rad(lat2 - lat1);
  const dLng = rad(lng2 - lng1);
  const a = Math.sin(dLat / 2) ** 2 + Math.cos(rad(lat1)) * Math.cos(rad(lat2)) * Math.sin(dLng / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(a));
}

// [name, lat, lng] — approximate neighbourhood centres in Chennai / greater Chennai.
const CENTRES = [
  ['Anna Nagar', 13.0878, 80.2165],
  ['T Nagar', 13.0418, 80.2341],
  ['Adyar', 13.0067, 80.2571],
  ['Velachery', 12.9805, 80.2203],
  ['Mylapore', 13.0344, 80.2687],
  ['Tambaram', 12.9249, 80.1000],
  ['Guindy', 13.0067, 80.2206],
  ['Kodambakkam', 13.0512, 80.2247],
  ['Perambur', 13.1189, 80.2362],
  ['Besant Nagar', 12.9996, 80.2667],
  ['Porur', 13.0366, 80.1565],
  ['Saidapet', 13.0217, 80.2233],
  ['Egmore', 13.0782, 80.2609],
  ['Nungambakkam', 13.0577, 80.2472],
  ['Royapettah', 13.0529, 80.2650],
  ['Thiruvanmiyur', 12.9830, 80.2597],
  ['Sholinganallur', 12.9010, 80.2279],
  ['Vadapalani', 13.0521, 80.2109],
  ['Virugampakkam', 13.0370, 80.1932],
  ['Valasaravakkam', 13.0399, 80.1798],
  ['Ambattur', 13.1143, 80.1548],
  ['Avadi', 13.1173, 80.1011],
  ['Ayanavaram', 13.1079, 80.2304],
  ['Choolaimedu', 13.0577, 80.2404],
  ['Chromepet', 12.9516, 80.1462],
  ['Purasaiwakkam', 13.1057, 80.2483],
  ['Washermanpet', 13.1193, 80.2872],
  ['Tondiarpet', 13.1274, 80.2939],
  ['Thiruvottiyur', 13.1355, 80.3010],
  ['Pallikaranai', 12.9330, 80.2094],
  ['Medavakkam', 12.9188, 80.1926],
  ['Madipakkam', 12.9055, 80.1981],
  ['Mogappair', 13.1143, 80.1848],
  ['Kilpauk', 13.0826, 80.2472],
  ['Pursawalkam', 13.0934, 80.2397],
  ['Sembiam', 13.1005, 80.2362],
  ['Siruseri', 12.8236, 80.2304],
  ['Pallavaram', 12.9675, 80.1491],
  ['Ashok Nagar', 13.0398, 80.2114],
  ['K K Nagar', 13.0390, 80.2028],
  ['Jawahar Nagar', 13.0870, 80.2420],
  ['Sowcarpet', 13.0946, 80.2785],
  ['George Town', 13.0919, 80.2870],
  ['Triplicane', 13.0585, 80.2710],
  ['Thousand Lights', 13.0536, 80.2560],
  ['Nandambakkam', 13.0132, 80.1947],
  ['Manapakkam', 13.0148, 80.1816],
  ['Mount Road', 13.0475, 80.2540],
  ['OMR', 12.9000, 80.2275],
  ['ECR', 12.9500, 80.2680],
  ['Marina Beach', 13.0550, 80.2824],
  ['Central Railway Station', 13.0827, 80.2757],
  ['Koyambedu', 13.0704, 80.1946],
  ['Arumbakkam', 13.0740, 80.2028],
  ['Anna Salai', 13.0530, 80.2470],
  ['Poonamallee', 13.0477, 80.0942],
  ['Nesapakkam', 13.0290, 80.2000],
  ['Alwarpet', 13.0350, 80.2560],
  ['R A Puram', 13.0220, 80.2610],
  ['CIT Nagar', 13.0350, 80.2250],
  ['Ullagaram', 12.9450, 80.1900],
  ['Adambakkam', 12.9370, 80.1950],
  ['Pazhavanthangal', 12.9580, 80.1690],
  ['Meenambakkam', 12.9878, 80.1717],
  ['Nanganallur', 12.9880, 80.1930],
  ['St Thomas Mount', 13.0077, 80.2010],
  ['Thorasapakkam', 12.9450, 80.1790],
  ['Semmancheri', 12.8830, 80.2200],
  ['Navalur', 12.8430, 80.2280],
  ['Perungudi', 12.9670, 80.2430],
  ['Karapakkam', 12.9430, 80.2400],
  ['Tharamani', 12.9500, 80.2400],
  ['Kotturpuram', 13.0140, 80.2470],
  ['Kottur', 13.0150, 80.2560],
  ['Abhiramapuram', 13.0330, 80.2620],
  ['Mandaveli', 13.0230, 80.2640],
  ['Santhome', 13.0280, 80.2770],
  ['Foreshore Estate', 13.0230, 80.2860],
  ['Sastri Nagar', 12.9900, 80.2640],
  ['Indira Nagar', 12.9870, 80.2700],
];

// Closest centre within 4 km, else null (treated as outside the covered area).
export function nearestArea(lat, lng, maxMeters = 4000) {
  const latN = Number(lat);
  const lngN = Number(lng);
  if (!Number.isFinite(latN) || !Number.isFinite(lngN)) return null;
  let best = null;
  for (const [name, clat, clng] of CENTRES) {
    const d = haversine(latN, lngN, clat, clng);
    if (d <= maxMeters && (!best || d < best.distanceMeters)) {
      best = { area: name, distanceMeters: Math.round(d) };
    }
  }
  return best;
}
