from datetime import datetime


class HyTekSDIFHandler:
    LINE_LENGTH = 160

    STROKE_MAP = {
        "FREE": "1",
        "BACK": "2",
        "BREAST": "3",
        "FLY": "4",
        "IM": "5",
    }

    COURSE_MAP = {
        "SCM": "S",
        "LCM": "L",
        "SCY": "Y",
    }

    def _pad_line(self, content: str) -> str:
        """Garantiza que cada registro tenga exactamente 160 caracteres."""
        if len(content) > self.LINE_LENGTH:
            return content[: self.LINE_LENGTH]
        return content.ljust(self.LINE_LENGTH, " ")

    def build_a0_header(self, org_code="1", software_name="AntigravitySwim") -> str:
        """Registro A0: Encabezado del archivo."""
        today = datetime.now().strftime("%m%d%Y")
        # Posiciones estándar SDIF v3
        line = (
            "A0"
            + org_code.ljust(1)
            + "V3      "
            + "01"  # File code: 01 = Meet Registrations / Results
            + " " * 30
            + software_name.ljust(20)
            + "1.0".ljust(10)
            + "Admin".ljust(20)
            + "0000000000".ljust(12)
            + today
        )
        return self._pad_line(line)

    def build_c1_team(self, team_code: str, team_name: str, short_name: str) -> str:
        """Registro C1: Datos del equipo para Team Manager."""
        line = (
            "C1"
            + "1"
            + " " * 8
            + team_code.ljust(6)
            + team_name.ljust(30)
            + short_name.ljust(16)
        )
        return self._pad_line(line)

    def build_d0_entry(
        self,
        swimmer_name: str,
        uss_id: str,
        dob: str,
        gender: str,
        distance: int,
        stroke: str,
        seed_time: str,
        course: str = "SCM",
    ) -> str:
        """
        Registro D0: Inscripción individual.
        swimmer_name: Formato 'Apellido, Nombre'
        dob: Formato 'MMDDYYYY'
        seed_time: Formato 'MM:SS.cc' o 'SS.cc'
        """
        stroke_code = self.STROKE_MAP.get(stroke.upper(), "1")
        course_code = self.COURSE_MAP.get(course.upper(), "S")

        line = (
            "D0"
            + "1"
            + " " * 8
            + swimmer_name.ljust(28)
            + uss_id.ljust(12)
            + "USA"  # Ciudadanía / Federación
            + dob.ljust(8)
            + "   "  # Edad (opcional si va DOB)
            + gender.upper().ljust(1)
            + "1"  # Event sex
            + str(distance).rjust(4)
            + stroke_code
            + "    "  # Event number
            + "  "  # Age code
            + datetime.now().strftime("%m%d%Y")
            + seed_time.rjust(8)
            + course_code
        )
        return self._pad_line(line)

    def build_z0_footer(self, total_records: int, c_count: int, d_count: int) -> str:
        """Registro Z0: Cierre obligatorio para que Meet Manager no marque archivo corrupto."""
        line = (
            "Z0"
            + "1"
            + " " * 8
            + "01"
            + " " * 30
            + "001"  # B records
            + str(c_count).zfill(3)
            + str(d_count).zfill(4)
        )
        return self._pad_line(line)

    def export_sd3(self, filepath: str, team_data: dict, entries: list[dict]) -> None:
        """Genera el archivo .sd3 listo para importar en Meet Manager / Team Manager."""
        lines = [
            self.build_a0_header(),
            self.build_c1_team(team_data["code"], team_data["name"], team_data["short"]),
        ]

        for entry in entries:
            lines.append(
                self.build_d0_entry(
                    swimmer_name=entry["name"],
                    uss_id=entry.get("id", ""),
                    dob=entry["dob"],
                    gender=entry["gender"],
                    distance=entry["distance"],
                    stroke=entry["stroke"],
                    seed_time=entry["seed_time"],
                    course=entry.get("course", "SCM"),
                )
            )

        lines.append(self.build_z0_footer(len(lines) + 1, 1, len(entries)))

        # Codificación ANSI/Windows-1252 y saltos de línea CRLF estrictos
        with open(filepath, "w", encoding="cp1252", newline="\r\n") as f:
            f.write("\n".join(lines) + "\n")

    def parse_sd3(self, filepath: str) -> dict:
        """Importa archivos .sd3 exportados desde Meet Manager (resultados) o Team Manager."""
        parsed = {"teams": [], "entries": []}
        with open(filepath, "r", encoding="cp1252") as f:
            for raw_line in f:
                line = raw_line.rstrip("\r\n")
                if len(line) < 2:
                    continue
                rec_type = line[0:2]

                if rec_type == "C1":
                    parsed["teams"].append({
                        "code": line[11:17].strip(),
                        "name": line[17:47].strip(),
                        "short": line[47:63].strip(),
                    })
                elif rec_type == "D0":
                    parsed["entries"].append({
                        "name": line[11:39].strip(),
                        "id": line[39:51].strip(),
                        "dob": line[54:62].strip(),
                        "gender": line[65:66].strip(),
                        "distance": int(line[67:71].strip() or 0),
                        "stroke": line[71:72].strip(),
                        "seed_time": line[85:93].strip(),
                        "finals_time": (
                            line[115:123].strip() if len(line) >= 123 else ""
                        ),
                    })
        return parsed


if __name__ == "__main__":
    handler = HyTekSDIFHandler()

    sample_team = {
        "code": "JSWIM",
        "name": "Centro de Entrenamiento JSwim",
        "short": "JSwim",
    }

    sample_entries = [
        {
            "name": "Perez, Jose",
            "id": "VEN1001",
            "dob": "05152010",
            "gender": "M",
            "distance": 100,
            "stroke": "FREE",
            "seed_time": "01:02.50",
            "course": "LCM",
        },
        {
            "name": "Rodriguez, Sofia",
            "id": "VEN1002",
            "dob": "08202012",
            "gender": "F",
            "distance": 50,
            "stroke": "FLY",
            "seed_time": "32.10",
            "course": "LCM",
        },
    ]

    filename = "ejemplo_inscripciones.sd3"
    handler.export_sd3(filename, sample_team, sample_entries)
    print(f"Archivo SD3 generado con éxito: {filename}")

    parsed_data = handler.parse_sd3(filename)
    print("Datos parseados:")
    print("Equipos:", parsed_data["teams"])
    print("Inscripciones:", len(parsed_data["entries"]))

