// REMOVED: @OnlyCurrentDoc restriction to allow Folder creation.

const CONFIG = {
  FOLDER_NAME: "Sheet_Exports_CSV",
  USE_TIMESTAMP_FOLDER: true
};

function onOpen() {
  SpreadsheetApp.getUi()
    .createMenu('📦 CSV Tools')
    .addItem('📤 Export All Tabs to Drive', 'exportTabsToCSV')
    .addSeparator()
    .addItem('🧱 Validate / Setup ERP Schema', 'ERP_SCHEMA_setupAll')
    .addToUi();
}

function exportTabsToCSV() {
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  const sheets = ss.getSheets();
  
  // 1. Get the location of the current Spreadsheet to save the folder next to it
  const ssId = ss.getId();
  const parentFolder = DriveApp.getFileById(ssId).getParents().next();
  
  console.log(`Spreadsheet is located in: ${parentFolder.getName()}`);

  // 2. Create the target folder in that location
  const folder = getOrCreateFolder(parentFolder, CONFIG.FOLDER_NAME);
  
  if (!folder) {
    SpreadsheetApp.getUi().alert("Error: Permissions denied or Drive storage issue.");
    return;
  }

  let successCount = 0;

  sheets.forEach(sheet => {
    const sheetName = sheet.getName();
    
    // Skip empty sheets
    if (sheet.getLastRow() === 0) return;

    try {
      const data = sheet.getDataRange().getValues();
      const csvContent = convertArrayToCsv(data);
      folder.createFile(sheetName + ".csv", csvContent, MimeType.CSV);
      successCount++;
    } catch (e) {
      console.error(`Failed to export ${sheetName}: ${e.message}`);
    }
  });

  SpreadsheetApp.getUi().alert(`Success! \n\nExported ${successCount} files to folder: "${folder.getName()}"`);
}

function convertArrayToCsv(data) {
  return data.map(row => {
    return row.map(cell => {
      let cellStr = String(cell);
      if (cellStr.includes('"')) {
        cellStr = cellStr.replace(/"/g, '""');
      }
      if (cellStr.search(/("|,|\n|\r)/g) >= 0) {
        cellStr = `"${cellStr}"`;
      }
      return cellStr;
    }).join(",");
  }).join("\n");
}

function getOrCreateFolder(parentFolder, baseName) {
  let folderName = baseName;
  
  if (CONFIG.USE_TIMESTAMP_FOLDER) {
    const dateStr = Utilities.formatDate(new Date(), Session.getScriptTimeZone(), "yyyy-MM-dd_HH-mm");
    folderName = `${baseName}_${dateStr}`;
  }

  try {
    // Create the folder inside the parent folder, not the root
    return parentFolder.createFolder(folderName);
  } catch (e) {
    console.error(`Folder creation failed: ${e.toString()}`);
    return null;
  }
}