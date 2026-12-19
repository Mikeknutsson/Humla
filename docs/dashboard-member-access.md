# Individuell åtkomst i Humla

Administration → Användare & behörigheter → välj konto.

- Grundbehörigheter är befintliga Hub-permissions, sparade tenant-specifikt i `hub_member_permission_overrides`. De styr faktisk data- och ändringsåtkomst. KPI-administration och transportadministration är breda behörigheter.
- Funktionsval är individuella dashboard-behörigheter med samma lagring. De styr sidomenyn, verktygssidan, direkt navigering och särskilda app-API:er. De inskränker inte delade Hub-RPC:er, RLS eller rapporternas gemensamma data. Dela inte ut en bred grundbehörighet om användaren inte får se dess data. Rapportvalen är inte en individuell rad-/fältbehörighet.
- Ägare kan inte begränsas av matrisen; endast ägare får ändra tilldelningar. Befintliga områdes- och rolltilldelningar är oförändrade. Inga nya rättigheter delas ut automatiskt.
- Markera grundbehörigheter för tillgänglighet, välj sedan vilka funktioner som får visas. Privilegier för Mitt område och Ruttplanerare följer fortfarande profil och befintliga tilldelningar.
- Vid ändrad behörighet uppdateras nya navigeringar och anrop; data som redan visats i en öppen flik kan inte återkallas.

Beslut BUILD: Humla behöver en gemensam administratörsvy för den befintliga Hub-authorizeringen. Standardroller räcker inte för blandade arbetsuppgifter. Separata system för identitet eller behörigheter införs inte.
