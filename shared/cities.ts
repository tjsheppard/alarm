// The cities of the bar's time zone list (GET /api/time/tzlist) and where they are, so that a location left on Auto needs no
// internet. "Universal" is left out: it is no city. Positions are from the time zone database's zone.tab, which is in the public
// domain; the cities it does not have were added by hand. One text rather than a map: it takes far less of the app's memory.
const CITIES =
  ";" +
  "Adak:51.88,-176.66;Adelaide:-34.92,138.58;Almaty:43.25,76.95;Amman:31.95,35.93;Amsterdam:52.37,4.9;" +
  "Anchorage:61.22,-149.9;Ankara:39.92,32.85;Ashgabat:37.95,58.38;Athens:37.97,23.72;Atlanta:33.75,-84.39;" +
  "Auckland:-36.87,174.77;Azores:37.73,-25.67;Baghdad:33.35,44.42;Baku:40.38,49.85;Bangkok:13.75,100.52;" +
  "Barbados:13.1,-59.62;Beijing:39.91,116.4;Beirut:33.88,35.5;Belgrade:44.83,20.5;Belo Horizonte:-19.92,-43.94;" +
  "Berlin:52.5,13.37;Bishkek:42.9,74.6;Bogota:4.6,-74.08;Boston:42.36,-71.06;Brazzaville:-4.27,15.28;" +
  "Brisbane:-27.47,153.03;Brussels:50.83,4.33;Buenos Aires:-34.6,-58.45;Cairo:30.05,31.25;" +
  "Cape Verde:14.93,-23.51;Caracas:10.5,-66.93;Casablanca:33.65,-7.58;Chicago:41.85,-87.65;" +
  "Chihuahua:28.63,-106.08;Colombo:6.93,79.85;Costa Rica:9.93,-84.08;Darwin:-12.47,130.83;Delhi:28.65,77.23;" +
  "Denver:39.74,-104.98;Dubai:25.3,55.3;Dushanbe:38.58,68.8;Fiji:-18.13,178.42;Gambier:-23.12,-134.97;" +
  "Godthab:64.18,-51.72;Guadalajara:20.67,-103.35;Guam:13.47,144.75;Halifax:44.65,-63.6;Harare:-17.83,31.05;" +
  "Helsinki:60.17,24.97;Hobart:-42.88,147.32;Hong Kong:22.28,114.15;Honolulu:21.31,-157.86;Houston:29.76,-95.37;" +
  "Inland Empire:33.95,-117.4;Irkutsk:52.27,104.33;Istanbul:41.02,28.97;Jakarta:-6.17,106.8;" +
  "Jerusalem:31.78,35.22;Kabul:34.52,69.2;Kaliningrad:54.72,20.5;Karachi:24.87,67.05;Katmandu:27.72,85.32;" +
  "Krasnoyarsk:56.02,92.83;Kuala Lumpur:3.17,101.7;Kuwait:29.33,47.98;Kyiv:50.43,30.52;Lahore:31.56,74.35;" +
  "London:51.51,-0.13;Los Angeles:34.05,-118.24;Madrid:40.4,-3.68;Magadan:59.57,150.8;Majuro:7.15,171.2;" +
  "Manaus:-3.13,-60.02;Mexico City:19.4,-99.15;Miami:25.77,-80.19;Midway:28.21,-177.37;Milan:45.46,9.19;" +
  "Minsk:53.9,27.57;Montevideo:-34.91,-56.21;Moscow:55.76,37.62;Nairobi:-1.28,36.82;New York:40.71,-74.01;" +
  "Novosibirsk:55.03,82.92;Omsk:55,73.4;Perth:-31.95,115.85;Philadelphia:39.95,-75.16;Phoenix:33.45,-112.07;" +
  "Rangoon:16.81,96.16;Regina:50.4,-104.65;Rio de Janeiro:-22.91,-43.17;Rome:41.9,12.48;Samara:53.2,50.15;" +
  "San Francisco:37.77,-122.42;Santiago:-33.45,-70.67;Sao Paulo:-23.53,-46.62;Sarajevo:43.87,18.42;" +
  "Seoul:37.55,126.97;South Georgia:-54.27,-36.53;St Johns:47.56,-52.71;Sydney:-33.87,151.22;Taipei:25.05,121.5;" +
  "Tbilisi:41.72,44.82;Tehran:35.67,51.43;Tijuana:32.53,-117.02;Tokyo:35.65,139.74;Tongatapu:-21.13,-175.2;" +
  "Ulaanbaatar:47.92,106.88;Vladivostok:43.17,131.93;Washington, D.C.:38.9,-77.04;Windhoek:-22.57,17.1;" +
  "Yakutsk:62,129.67;Yekaterinburg:56.85,60.6;Yerevan:40.18,44.5;Zhengzhou:34.76,113.65;";

/** The latitude and longitude of a city of the time zone list, or null when it is not in it. */
export function cityPosition(name: string): { lat: number; lon: number } | null {
  const start = CITIES.indexOf(`;${name}:`);
  if (name === "" || start < 0) return null;
  const from = start + name.length + 2;
  const [lat, lon] = CITIES.slice(from, CITIES.indexOf(";", from)).split(",").map(Number);
  return { lat, lon };
}
