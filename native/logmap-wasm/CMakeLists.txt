cmake_minimum_required(VERSION 3.14)
project(spoolmark_logmap_wasm LANGUAGES CXX)

set(CMAKE_CXX_STANDARD 17)
set(CMAKE_CXX_STANDARD_REQUIRED ON)

# Always vendor Eigen for reproducible WASM builds.
set(GC_ALWAYS_DOWNLOAD_EIGEN ON CACHE BOOL "" FORCE)
set(BUILD_SHARED_LIBS OFF CACHE BOOL "" FORCE)

# geometry-central throws on bad meshes; catch those in the WASM API.
if(EMSCRIPTEN)
  set(CMAKE_CXX_FLAGS "${CMAKE_CXX_FLAGS} -fexceptions")
  add_compile_options(-fexceptions)
endif()

add_subdirectory(geometry-central)

add_executable(logmap_wasm src/logmap_api.cpp)
target_link_libraries(logmap_wasm PRIVATE geometry-central)

if(EMSCRIPTEN)
  set_target_properties(logmap_wasm PROPERTIES
    OUTPUT_NAME "logmap"
    SUFFIX ".js"
  )
  target_compile_options(logmap_wasm PRIVATE -fexceptions)
  target_link_options(logmap_wasm PRIVATE
    "SHELL:-s MODULARIZE=1"
    "SHELL:-s EXPORT_ES6=1"
    "SHELL:-s EXPORT_NAME=createLogmapModule"
    "SHELL:-s ENVIRONMENT=web,worker,node"
    "SHELL:-s ALLOW_MEMORY_GROWTH=1"
    "SHELL:-s INITIAL_MEMORY=134217728"
    "SHELL:-s MAXIMUM_MEMORY=1073741824"
    "SHELL:-s FILESYSTEM=0"
    "SHELL:-s DISABLE_EXCEPTION_CATCHING=0"
    "SHELL:-fexceptions"
    "SHELL:-s EXPORTED_FUNCTIONS=['_gc_compute_logmap','_gc_logmap_last_error','_malloc','_free']"
    "SHELL:-s EXPORTED_RUNTIME_METHODS=['ccall','cwrap','UTF8ToString','HEAPF64','HEAP32','HEAPU8','getValue','setValue']"
    "SHELL:-O2"
  )
endif()
