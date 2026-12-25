In this project, I get hands-on with finetuning the cofolding model rosettafold3 to predict protein–ligand complexes. 

Here’s what I did in the fine-tuning part of the project.

Model selection
Protein selection
Dataset preparation
First finetuning run
Test of the first finetuned model
Improving on the baseline
Test of the final finetuned model

## Model selection
For this project I wanted to build experience with state-of-the-art open folding model, used in industry and research. The FoldBench leaderboard offers a public comparison[6] and RoseTTAFold3 stood out as the best model overall after AlphaFold3. Finetuning this model comfortably fits within the 48GB of A6000 GPU that I've borrowed from RunPod for these experiments.

<RoseTTAFold3 schema in ~/.gemini/antigravity/brain/e451b62d-5636-4114-9259-be4e356c86ea/rf3_architecture.html, put only the overall architecture, not the finetuning tab. Don't put any tab at all, just the schema.>

Training cutoff for this model is January 2024, this will guide the dataset split for training/validation/test. I need to prevent data-leakage, more of that in the next section.

## Protein selection
I needed a protein with enough good crystal structures to train and test on. Ideally, the complexes would come from different papers and ligand series to improve diversity and avoid obvious leakage. My query to the RCSB Search API returned 5,892 polymer-entity hits. I pulled validation and citation data for 2,919 entries and checked the coordinates for 982 entries from the leading candidates.

I kept human X-ray structures at 2.5 Å resolution or better with at least one nonpolymer. That gave me a starting point for judging ligand geometry alongside the ligand-specific checks.
The ligand had to be organic, weigh 150–850 Da, and have at least 10 heavy atoms to filter out very small fragments. I required a real-space correlation coefficient (RSCC) of at least 0.85 to favor ligands that fit the experimental electron density, and a mean occupancy of at least 0.90 to favor ligands modeled at near-full occupancy. I checked that all expected heavy atoms were present and that the ligand came within 4.5 Å of at least three target residues to make sure it made contacts.
I left out ligands with recorded covalent links, common cofactors as the scored ligand, and crystallization additives.
I kept metal-coordinating ligands. Metal coordination makes the problem harder, but excluding those ligands would remove relevant binding modes for targets like CA2, where some ligands bind the catalytic zinc.
I required both deposition and first release on or after 1 February 2024. That excludes the entire month of the latest documented RF3 training cutoff (January 2024), the latest cutoff among the checkpoints I used. For the shortlist, I also checked linked publication dates through Crossref and dropped exact target–ligand pairs already in the PDB through January 2024.
To keep the shortlist diverse, I took the qualifying copy with the highest RSCC when an entry contained several copies of the same ligand. I used full InChIKeys to count distinct ligands, Bemis–Murcko scaffolds to group their chemistry[1], and DOIs to count papers. I grouped ring-free molecules by their connectivity.

Two proteins stood out.

Shortlist after the historical target–ligand check
Target	Entries	Distinct ligands	Papers	Distinct paper and scaffold subset
KRAS	63	46	21	21
Carbonic anhydrase II (CA2)	34	32	17	15
Human carbonic anhydrase II with its bound ligand and catalytic zinc. 9GU7 in RCSB Mol*[2]
Experimental KRAS complex. 9E5F in RCSB Mol*[3]

To validate these proteins I then ran frozen RF3 on some of their complexes. On the eight KRAS validation complexes, RF3 had trouble with the binding pocket and the median backbone error was 5.35 Å. I left KRAS there. CA2 gave me a better starting point: three of eight top-ranked poses were within 2 Å of the crystal ligand and passed PoseBusters.

Frozen RF3 on the validation complexes
Metric	KRAS	CA2
Usable top-ranked pose	0/8	3/8
Usable pose among three samples	0/8	5/8
Median top-ranked ligand RMSD	15.27 Å	1.33 Å
Median top-ranked backbone RMSD	5.35 Å	0.18 Å

## Dataset preparation
I dropped three CA2 entries whose ligand SMILES failed RDKit sanitization and two that used artificial iron-containing catalysts. Before making the split, I grouped structures if they shared a paper DOI, exact ligand, scaffold, or a radius-2 Morgan fingerprint Tanimoto similarity of at least 0.70[4]. That left me with 15 training complexes across four groups, eight validation complexes, and four test complexes across two groups. I kept two related complexes reserved with validation.

<insert here the split with crystal names linked to rcsb.>

## First finetuning run
I fine-tuned all of RF3’s structure-prediction weights across the trunk, diffusion network, and distogram head, for a total of about 354 million trainable parameters. The confidence head stayed frozen.

<RoseTTAFold3 schema in ~/.gemini/antigravity/brain/e451b62d-5636-4114-9259-be4e356c86ea/rf3_architecture_full_ft.html>

I made two passes over the 15 structures on a RunPod RTX A6000 using AdamW at 1e-5. I used RF3’s diffusion and distogram losses, with BF16 for the forward pass and FP32 for the rigid alignment in the diffusion loss. I used one recycle and one noise draw per update. All 30 updates took about six minutes and peaked at 11.7 GiB of VRAM. Then I saved the weights and reloaded them for the comparison.

At prediction time, I gave both versions the same protein sequence, vertebrate sequence alignment, ligand SMILES, and catalytic zinc. I used the crystal coordinates for training and scoring and ran predictions without crystal coordinates or structural templates. I generated three poses per complex from each model at seed 101, with ten recycles and 200 diffusion steps.

## Test of the first finetuned model

TL;DR the frozen model beats the full-finetuning.

For scoring, I aligned each predicted protein backbone to the crystal and measured how far the ligand had moved, accounting for equivalent atoms. I counted a pose as usable if the ligand RMSD was at most 2 Å and the pose passed PoseBusters[8]. I ran the same checks on the crystal structures. All four test crystals passed, and one validation crystal failed the aromatic-ring flatness check.

Paired RoseTTAFold3 pose-recovery results
Metric	Validation	Held-out test
Frozen	Tuned	Frozen	Tuned
Usable top-ranked pose	3/8	3/8	2/4	1/4
Usable pose among three samples	5/8	6/8	4/4	2/4
Median top-ranked ligand RMSD	1.33 Å	1.71 Å	1.92 Å	3.78 Å
Median top-ranked backbone RMSD	0.18 Å	0.19 Å	0.23 Å	0.24 Å
Frozen RF3
0.35 Å ligand RMSD

Fine-tuned RF3
5.42 Å ligand RMSD

Held-out CA2 complex 30XX. Both top-ranked poses are aligned on protein Cα atoms and start at the same viewing angle and scale. Beige sticks mark the crystal ligand, the pale ribbon shows the crystal protein, and purple marks crystal zinc.[9]
The biggest change was in two test complexes from one paper, 30TA and 30XX[9]. The pretrained model sampled a usable pose for both. After tuning, every sample for either complex was more than 5 Å away from the crystal pose.

30TA · held-out test

Frozen, top-ranked · 2.33 Å
The frozen model ranked a 2.33 Å pose first but also sampled a usable 0.61 Å pose. The best fine-tuned sample was 5.15 Å away. 30TA [9]
I saw a different problem on validation example 9T58[10]. The tuned model found a valid pose at 1.07 Å and ranked a 4.64 Å pose first. Looking at all three predictions helped me see when the model missed the pose entirely and when it simply picked the wrong one.

## Improving on the baseline

I analysed what went wrong on this first attempt.

<RoseTTAFold3 schema in ~/.gemini/antigravity/brain/e451b62d-5636-4114-9259-be4e356c86ea/rf3_architecture_option_g.html>

<RoseTTAFold3 schema in ~/.gemini/antigravity/brain/e451b62d-5636-4114-9259-be4e356c86ea/rf3_architecture_option_i.html>


## Test of the final finetuned model