# Fordonskontrolls tekniska fordonsdata

Läsbehörig adapter för befintlig Fordonskontroll-anslutning. Den begär tekniska fält från det dokumenterade Fleet Manager-API:t och matchar leverantörens ID och registreringsnummer mot Humla Hub. Endast aktiva fordon som ingår i viktmodulen tas med.

Deploya med JWT-kontrollen i funktionen (`--no-verify-jwt`). Funktionen verifierar en användares JWT och `kpi.manage` för den valda organisationen. Intern driftkontroll kan använda Hubbs befintliga worker-nyckel.

Resultatet innehåller registrerade uppgifter som kan granskas i viktmodulen. Axlar och släpkoppling bedöms separat. Det testade API-svaret innehöll inga axelvärden. Vägda lastprofiler kommer från verksamheten.
