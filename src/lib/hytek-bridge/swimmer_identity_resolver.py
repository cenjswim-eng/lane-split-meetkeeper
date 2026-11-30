"""
Swimmer Identity Resolver & Strict Club Isolation Engine (Python)

Implementa:
1. Normalización de nombres (sin acentos, minúsculas, sin símbolos, orden alfabético de tokens).
2. Similitud mediante SequenceMatcher (Gestalt pattern matching, ratio >= 0.85).
3. Coincidencia por ID Federativo (FEVEDA, USS, cédula) o DOB + Similitud.
4. Procesamiento de resultados de torneos con aislamiento estricto de club y unificación de perfiles.
"""

from difflib import SequenceMatcher
import re
import unicodedata
from typing import Dict, List, Optional, Any


class SwimmerIdentityResolver:

    def __init__(self, db_swimmers: List[Dict[str, Any]]):
        """
        db_swimmers: Lista de atletas ya registrados en swimlanecoach.app
        Ejemplo: [{"id": "uuid-1", "full_name": "Perez, Juan", "dob": "05142010", "fed_id": "12345", "is_club_member": True, "aliases": ["JSWIM"]}]
        """
        self.swimmers = db_swimmers

    @staticmethod
    def normalize_name(raw_name: str) -> str:
        """Elimina tildes, comas, espacios extra y ordena alfabéticamente los tokens."""
        if not raw_name:
            return ""
        # Quitar acentos mediante descomposición canónica NFKD
        nfkd = unicodedata.normalize("NFKD", raw_name)
        ascii_str = "".join([c for c in nfkd if not unicodedata.combining(c)])
        # Limpiar caracteres especiales y pasar a minúsculas
        clean = re.sub(r"[^a-zA-Z\s]", " ", ascii_str).lower()
        # Ordenar palabras para igualar "Perez, Juan Carlos" con "Juan Carlos Perez"
        tokens = sorted(clean.split())
        return " ".join(tokens)

    @staticmethod
    def normalize_dob(dob: Optional[str]) -> str:
        """Normaliza fechas MMDDYYYY, YYYY-MM-DD o DD/MM/YYYY a MMDDYYYY."""
        if not dob:
            return ""
        clean = dob.strip()
        # Formato ISO YYYY-MM-DD o YYYY/MM/DD
        iso_match = re.match(r"^(\d{4})[-/.](\d{2})[-/.](\d{2})$", clean)
        if iso_match:
            yyyy, mm, dd = iso_match.groups()
            return f"{mm}{dd}{yyyy}"
        # Formato DD/MM/YYYY o DD-MM-YYYY
        dmy_match = re.match(r"^(\d{2})[-/.](\d{2})[-/.](\d{4})$", clean)
        if dmy_match:
            dd, mm, yyyy = dmy_match.groups()
            return f"{mm}{dd}{yyyy}"
        digits = re.sub(r"\D", "", clean)
        if len(digits) == 8 and (digits.startswith("19") or digits.startswith("20")):
            # YYYYMMDD
            return f"{digits[4:6]}{digits[6:8]}{digits[0:4]}"
        return digits

    def _name_similarity(self, name_a: str, name_b: str) -> float:
        norm_a = self.normalize_name(name_a)
        norm_b = self.normalize_name(name_b)
        return SequenceMatcher(None, norm_a, norm_b).ratio()

    def find_matching_swimmer(
        self, name: str, dob: str, fed_id: str = ""
    ) -> Optional[Dict[str, Any]]:
        """Busca si el atleta ya existe en la base de datos."""
        clean_fed_id = fed_id.strip() if fed_id else ""
        clean_fed_num = re.sub(r"^[VvEeJj]-?", "", clean_fed_id)
        norm_target_dob = self.normalize_dob(dob)

        for swimmer in self.swimmers:
            swimmer_fed_id = str(swimmer.get("fed_id", "")).strip()
            swimmer_fed_num = re.sub(r"^[VvEeJj]-?", "", swimmer_fed_id)

            # 1. Coincidencia por ID Federativo (FEVEDA / USS / FINA / Cédula)
            if clean_fed_id and len(clean_fed_id) > 3 and swimmer_fed_id:
                if (
                    clean_fed_id.upper() == swimmer_fed_id.upper()
                    or (len(clean_fed_num) > 3 and clean_fed_num == swimmer_fed_num)
                ):
                    return swimmer

            # 2. Coincidencia por Fecha de Nacimiento + Similitud de Nombre (>= 85%)
            swimmer_dob = self.normalize_dob(swimmer.get("dob"))
            if norm_target_dob and swimmer_dob and norm_target_dob == swimmer_dob:
                if self._name_similarity(name, swimmer.get("full_name", "")) >= 0.85:
                    return swimmer

        return None

    def process_meet_results(
        self, parsed_entries: List[Dict[str, Any]], home_team_codes: List[str]
    ) -> Dict[str, Any]:
        """
        Procesa resultados completos de un torneo.
        - Unifica perfiles duplicados.
        - Importa resultados de atletas del club aunque naden por ADAEL, LAR, LARA u otro equipo.
        - Descarta atletas de equipos externos para evitar contaminación.
        """
        imported_results = []
        merged_profiles = []
        skipped_external = 0

        home_codes_upper = [c.upper().strip() for c in home_team_codes if c.strip()]

        for entry in parsed_entries:
            team_code = entry.get("team_code", "").upper().strip()
            existing_swimmer = self.find_matching_swimmer(
                name=entry.get("name", ""),
                dob=entry.get("dob", ""),
                fed_id=entry.get("id", ""),
            )

            is_home_team = team_code in home_codes_upper if team_code else False
            is_registered_member = (
                existing_swimmer is not None
                and existing_swimmer.get("is_club_member", True)
            )

            # Regla: Importar si pertenece al equipo local O si ya está registrado en el club (aunque nade por otro código)
            if is_home_team or is_registered_member:
                result_item = entry.copy()
                if existing_swimmer:
                    # Unificación de perfil
                    result_item["swimmer_id"] = existing_swimmer.get("id")
                    result_item["matched_name"] = existing_swimmer.get("full_name")

                    # Si compitió bajo otro código (ej. ADAEL, LARA, UNAT), se registra el alias
                    if team_code and team_code not in home_codes_upper:
                        if "aliases" not in existing_swimmer:
                            existing_swimmer["aliases"] = []
                        if team_code not in existing_swimmer["aliases"]:
                            existing_swimmer["aliases"].append(team_code)
                            merged_profiles.append({
                                "swimmer_id": existing_swimmer.get("id"),
                                "full_name": existing_swimmer.get("full_name"),
                                "added_alias": team_code,
                            })
                else:
                    result_item["swimmer_id"] = None  # Nuevo atleta del club local

                imported_results.append(result_item)
            else:
                skipped_external += 1

        return {
            "imported_results": imported_results,
            "imported_count": len(imported_results),
            "skipped_external": skipped_external,
            "merged_profiles": merged_profiles,
        }


if __name__ == "__main__":
    # Demostración y validación en tiempo de ejecución
    club_db = [
        {
            "id": "ath-001",
            "full_name": "Perez, Juan Carlos",
            "dob": "05142010",
            "fed_id": "12345678",
            "is_club_member": True,
            "aliases": ["JSWIM"],
        },
        {
            "id": "ath-002",
            "full_name": "Gomez, Sofia",
            "dob": "11032012",
            "fed_id": "87654321",
            "is_club_member": True,
            "aliases": ["JSWIM"],
        },
    ]

    resolver = SwimmerIdentityResolver(club_db)

    # Nombres invertidos e idénticos en tokens
    print("Normalización 1:", resolver.normalize_name("Perez, Juan Carlos"))
    print("Normalización 2:", resolver.normalize_name("Juan Carlos Perez"))
    print("Similitud:", resolver._name_similarity("Perez, Juan Carlos", "Juan Carlos Perez"))

    # Simulación de torneo donde:
    # 1. Juan Carlos Perez nada por la Asociación LARA (código ADAEL)
    # 2. Sofia Gomez nada por JSWIM
    # 3. Carlos Mendoza es un atleta extranjero de otro club (HOCAL)
    torneo = [
        {"name": "Juan Carlos Perez", "dob": "05142010", "id": "12345678", "team_code": "ADAEL", "event": "100m Libre", "time": "58.40"},
        {"name": "Gomez Sofia", "dob": "11032012", "id": "87654321", "team_code": "JSWIM", "event": "50m Mariposa", "time": "31.20"},
        {"name": "Mendoza, Carlos", "dob": "01012011", "id": "99999999", "team_code": "HOCAL", "event": "100m Pecho", "time": "1:15.00"},
    ]

    output = resolver.process_meet_results(torneo, home_team_codes=["JSWIM"])
    print(f"Importados: {output['imported_count']}, Omitidos externos: {output['skipped_external']}")
    print("Perfiles unificados:", output["merged_profiles"])
    for r in output["imported_results"]:
        print(" - Resultado:", r["name"], "-> swimmer_id:", r.get("swimmer_id"), "vía", r.get("team_code"))
