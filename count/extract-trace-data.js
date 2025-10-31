#!/usr/bin/env node

const fs = require('fs');
const path = require('path');
const { execSync } = require('child_process');

/**
 * Извлекает данные HTTP запросов из Playwright Trace файлов
 */
class TraceDataExtractor {
    constructor(traceDir = path.resolve(__dirname, '../test-results')) {
        this.traceDir = path.isAbsolute(traceDir) ? traceDir : path.resolve(__dirname, traceDir);
        this.extractedData = [];
    }

    /**
     * Находит все trace.zip файлы в директории
     */
    findTraceFiles() {
        const traceFiles = [];
        
        const findInDir = (dir) => {
            const items = fs.readdirSync(dir, { withFileTypes: true });
            
            for (const item of items) {
                const fullPath = path.join(dir, item.name);
                
                if (item.isDirectory()) {
                    findInDir(fullPath);
                } else if (item.isFile() && item.name === 'trace.zip') {
                    traceFiles.push(fullPath);
                }
            }
        };
        
        if (fs.existsSync(this.traceDir)) {
            findInDir(this.traceDir);
        }
        
        return traceFiles;
    }

    /**
     * Извлекает данные из trace.zip файла
     */
    extractFromTraceFile(traceFile) {
        console.log(`\n📁 Извлекаем данные из: ${traceFile}`);
        
        try {
            // Создаем временную директорию для извлечения
            const tempDir = path.join(__dirname, 'temp-trace');
            if (fs.existsSync(tempDir)) {
                fs.rmSync(tempDir, { recursive: true });
            }
            fs.mkdirSync(tempDir, { recursive: true });
            
            // Извлекаем trace.zip
            execSync(`unzip -q "${traceFile}" -d "${tempDir}"`);
            
            // Ищем network файлы
            const networkFiles = this.findNetworkFiles(tempDir);
            
            for (const networkFile of networkFiles) {
                const data = this.parseNetworkFile(networkFile);
                if (Array.isArray(data) && data.length > 0) {
                    this.extractedData.push(...data);
                }
            }
            
            // Очищаем временную директорию
            fs.rmSync(tempDir, { recursive: true });
            
        } catch (error) {
            console.error(`❌ Ошибка при извлечении из ${traceFile}:`, error.message);
        }
    }

    /**
     * Находит все network файлы в директории
     */
    findNetworkFiles(dir) {
        const networkFiles = [];
        
        const findInDir = (currentDir) => {
            const items = fs.readdirSync(currentDir, { withFileTypes: true });
            
            for (const item of items) {
                const fullPath = path.join(currentDir, item.name);
                
                if (item.isDirectory()) {
                    findInDir(fullPath);
                } else if (item.isFile() && item.name.includes('network')) {
                    networkFiles.push(fullPath);
                }
            }
        };
        
        findInDir(dir);
        return networkFiles;
    }

    /**
     * Парсит network файл и извлекает HTTP данные
     */
    parseNetworkFile(networkFile) {
        try {
            const content = fs.readFileSync(networkFile, 'utf8');
            
            // В Playwright .network файлы — NDJSON: по одному JSON-объекту в строке
            const lines = content.split(/\r?\n/).filter(Boolean);
            const parsedSnapshots = [];
            
            for (const line of lines) {
                try {
                    const data = JSON.parse(line);
                    if (data.type === 'resource-snapshot' && data.snapshot) {
                        const snapshot = data.snapshot;
                        parsedSnapshots.push({
                            timestamp: snapshot.startedDateTime,
                            duration: snapshot.time,
                            request: {
                                method: snapshot.request?.method,
                                url: snapshot.request?.url,
                                headers: this.parseHeaders(snapshot.request?.headers),
                                body: snapshot.request?.postData?.text,
                                cookies: snapshot.request?.cookies || []
                            },
                            response: {
                                status: snapshot.response?.status,
                                statusText: snapshot.response?.statusText,
                                headers: this.parseHeaders(snapshot.response?.headers),
                                body: snapshot.response?.content?.text,
                                cookies: snapshot.response?.cookies || []
                            }
                        });
                    }
                } catch (_) {
                    // Пропускаем некорректные строки, продолжаем разбор
                }
            }
            
            return parsedSnapshots;
            
        } catch (error) {
            console.error(`❌ Ошибка при парсинге ${networkFile}:`, error.message);
        }
        
        return [];
    }

    /**
     * Преобразует массив заголовков в объект
     */
    parseHeaders(headers) {
        if (!headers || !Array.isArray(headers)) {
            return {};
        }
        
        const result = {};
        for (const header of headers) {
            if (header.name && header.value) {
                result[header.name] = header.value;
            }
        }
        return result;
    }

    /**
     * Сохраняет извлеченные данные в JSON файл
     */
    saveToFile(outputFile = 'extracted-trace-data.json') {
        const outputPath = path.join(__dirname, outputFile);
        
        const result = {
            extractedAt: new Date().toISOString(),
            totalRequests: this.extractedData.length,
            requests: this.extractedData
        };
        
        fs.writeFileSync(outputPath, JSON.stringify(result, null, 2));
        console.log(`\n💾 Данные сохранены в: ${outputPath}`);
        console.log(`📊 Извлечено запросов: ${this.extractedData.length}`);
    }

    /**
     * Основной метод для извлечения всех данных
     */
    extractAll() {
        console.log('🔍 Поиск trace файлов...');
        
        const traceFiles = this.findTraceFiles();
        
        if (traceFiles.length === 0) {
            console.log('❌ Trace файлы не найдены');
            return;
        }
        
        console.log(`📁 Найдено trace файлов: ${traceFiles.length}`);
        
        for (const traceFile of traceFiles) {
            this.extractFromTraceFile(traceFile);
        }
        
        if (this.extractedData.length > 0) {
            this.saveToFile();
        } else {
            console.log('❌ Не удалось извлечь данные');
        }
    }
}

// Запуск извлечения
if (require.main === module) {
    const argDir = process.argv[2];
    const dir = argDir
        ? (path.isAbsolute(argDir) ? argDir : path.resolve(__dirname, argDir))
        : path.resolve(__dirname, '../test-results');
    const extractor = new TraceDataExtractor(dir);
    extractor.extractAll();
}

module.exports = TraceDataExtractor;
