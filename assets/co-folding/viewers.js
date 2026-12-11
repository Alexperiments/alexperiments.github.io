export async function initializeViewers(article) {
  const base = import.meta.url;
  function loadCoordinates(filename) {
    return fetch(new URL(filename, base)).then(response => {
      if (!response.ok) throw new Error('Could not load the molecular coordinates.');
      return response.json();
    });
  }

  const [structures, comparisons] = await Promise.all([
    loadCoordinates('./coordinates.json'),
    loadCoordinates('./pose-comparisons.json'),
    new Promise((resolve, reject) => {
      const library = document.createElement('script');
      library.src = new URL('./3dmol.js', base);
      library.onload = resolve;
      library.onerror = reject;
      document.head.append(library);
    }),
  ]);

  const sceneColors = { ca2: "#b96838", kras: "#b96838", frozen: "#65c7b7", tuned: "#ef8f67" };

  for (const viewport of article.querySelectorAll("[data-molecule]")) {
    const scene = viewport.dataset.molecule;
    const comparison = comparisons[scene];
    const isPocket = Boolean(comparison) || scene === "frozen" || scene === "tuned";
    try {
      const viewer = window.$3Dmol.createViewer(viewport, {
        backgroundColor: "#211612",
        projection: "orthographic",
      });
      const protein = viewer.addModel(comparison?.protein ?? structures[isPocket ? "pocket" : scene], "pdb");
      if (protein.selectedAtoms({ atom: "CA", hetflag: false }).length < 100) {
        throw new Error("The protein coordinates could not be loaded.");
      }
      protein.setStyle({ hetflag: false }, {
        cartoon: { color: isPocket ? "#d3d4c2" : "#74b4a1", opacity: isPocket ? 0.30 : 1 },
      });
      protein.setStyle({ resn: "ZN" }, { sphere: { color: "#7959a2", radius: 0.5 } });
      protein.setStyle({ resn: "MG" }, { sphere: { color: "#7959a2", radius: 0.5 } });
      protein.setStyle({ resn: "GDP" }, { stick: { color: "#416592", radius: 0.16 } });

      function addLigand(coordinates, color) {
        const ligand = viewer.addModel(coordinates, "sdf");
        if (ligand.selectedAtoms({}).length < 10) {
          throw new Error("The ligand coordinates could not be loaded.");
        }
        ligand.setStyle({}, { stick: { color, radius: isPocket ? 0.22 : 0.25 } });
        return ligand;
      }

      if (comparison) {
        const select = viewport.closest("figure").querySelector("[data-pose-select]");
        const poses = Object.entries(comparison.poses).map(([key, coordinates]) => [
          key, addLigand(coordinates, key.startsWith("frozen") ? sceneColors.frozen : sceneColors.tuned),
        ]);
        function showSelectedPose() {
          for (const [key, ligand] of poses) {
            if (key === select.value) ligand.show();
            else ligand.hide();
          }
          viewer.render();
        }
        select.addEventListener("change", showSelectedPose);
        showSelectedPose();
      } else {
        addLigand(structures[isPocket ? scene : scene + "Ligand"], sceneColors[scene]);
      }
      if (isPocket) {
        const observed = viewer.addModel(comparison?.observed ?? structures.observed, "sdf");
        observed.setStyle({}, { stick: { color: "#cabdae", radius: 0.13 } });
        viewer.zoomTo({ model: observed });
        viewer.zoom(comparison ? 0.62 : 0.74);
      } else {
        viewer.zoomTo();
        viewer.zoom(0.90);
      }
      viewer.render();
      const initialView = viewer.getView().slice();

      viewport.addEventListener("keydown", event => {
        const directions = {
          ArrowLeft: ["y", -12, -16, 0],
          ArrowRight: ["y", 12, 16, 0],
          ArrowUp: ["x", -12, 0, -16],
          ArrowDown: ["x", 12, 0, 16],
        };
        const direction = directions[event.key];
        if (direction) {
          const [axis, angle, dx, dy] = direction;
          if (event.shiftKey) viewer.translate(dx, dy);
          else viewer.rotate(angle, axis);
        } else if (event.key === "+" || event.key === "=") {
          viewer.zoom(1.2);
        } else if (event.key === "-") {
          viewer.zoom(1 / 1.2);
        } else if (event.key === "Home") {
          viewer.setView(initialView);
        } else {
          return;
        }
        event.preventDefault();
        event.stopPropagation();
      });
    } catch (error) {
      viewport.replaceChildren();
      viewport.classList.add("molecule-unavailable");
      viewport.textContent = "Interactive 3D requires a WebGL-enabled browser.";
      console.warn("Molecular viewer could not open.", error);
    }
  }
}
